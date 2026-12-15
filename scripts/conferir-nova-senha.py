"""Confere a tela Nova senha e o aviso de link vencido no navegador (Edge sem janela).

Sobe o Vite na porta 5391 com um Supabase de mentira (projeto-de-teste.invalid) e intercepta tudo o que vai para
ele: nada sai para a rede e nenhuma conta real e usada. As portas 5331 e 9345 sao do `npm run navegar`.

Uso: py scripts/conferir-nova-senha.py [pasta-das-fotos]
Sai com 0 se tudo passou, 1 se algo reprovou.
"""
import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

PORTA = 5391
BASE = f'http://localhost:{PORTA}/'
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOTOS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(RAIZ, 'capturas-nova-senha')
CHAVE_SESSAO = 'sb-projeto-de-teste-auth-token'
MSG_VENCIDO = 'Este link venceu ou já foi usado. Peça um link novo.'
SENHA = 'senha-nova-123'

falhas = []


def reprovar(msg):
    falhas.append(msg)
    print('  REPROVADO:', msg)


def confere(cond, msg):
    if not cond:
        reprovar(msg)


def b64(o):
    return base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b'=').decode()


def jwt_inventado(agora):
    corpo = {'sub': '00000000-0000-4000-8000-000000000001', 'aud': 'authenticated', 'role': 'authenticated',
             'email': 'pessoa@exemplo.invalid', 'exp': agora + 3600}
    return f"{b64({'alg': 'HS256', 'typ': 'JWT'})}.{b64(corpo)}.x"


CONTA = {
    'id': '00000000-0000-4000-8000-000000000001', 'aud': 'authenticated', 'role': 'authenticated',
    'email': 'pessoa@exemplo.invalid', 'email_confirmed_at': '2026-01-01T00:00:00Z', 'app_metadata': {},
    'user_metadata': {}, 'created_at': '2026-01-01T00:00:00Z', 'updated_at': '2026-01-01T00:00:00Z',
}


def hash_recovery(token):
    agora = int(time.time())
    return f'#access_token={token}&expires_in=3600&expires_at={agora + 3600}&refresh_token=rt-inventado&token_type=bearer&type=recovery'


HASH_VENCIDO = ('#error=access_denied&error_code=otp_expired&'
                'error_description=Email+link+is+invalid+or+has+expired')

# O link da administracao: o endereco do app com o token_hash no # (inventados: o "bom" cria a sessao, o "vencido" da 403).
# Nunca sao impressos: o script so confere.
TOKEN_BOM = '0f1e2d3c' * 7
TOKEN_VENCIDO = '9a8b7c6d' * 7


def hash_do_link(token):
    return f'#token_hash={token}&type=recovery'


def sessao_guardada():
    agora = int(time.time())
    return json.dumps({'access_token': jwt_inventado(agora), 'refresh_token': 'rt-inventado', 'expires_in': 3600,
                       'expires_at': agora + 3600, 'token_type': 'bearer', 'user': CONTA})


def esperar_porta(proc):
    for _ in range(120):
        if proc.poll() is not None:
            raise RuntimeError('o Vite saiu antes de subir')
        try:
            socket.create_connection(('localhost', PORTA), timeout=0.5).close()
            return
        except OSError:
            pass
        time.sleep(0.5)
    raise RuntimeError('o Vite nao subiu em 60 s')


class Cenario:
    """Um contexto novo, com a rede de mentira e as coletas de console e de PUT."""

    def __init__(self, browser, largura, sessao=False):
        self.puts = []
        # verifies: so qual token veio ('bom', 'vencido' ou 'outro'), nunca o token; ordem: a sequencia de verify e PUT.
        self.verifies = []
        self.ordem = []
        self.erros = []
        self.fora = []
        self.ctx = browser.new_context(viewport={'width': largura, 'height': 800}, service_workers='block')
        self.ctx.route('**/*', self._rota)
        if sessao:
            valor = sessao_guardada()
            self.ctx.add_init_script(
                f"if (!sessionStorage.getItem('__semeado')) {{ sessionStorage.setItem('__semeado','1'); "
                f"localStorage.setItem({json.dumps(CHAVE_SESSAO)}, {json.dumps(valor)}); }}")
        self.page = self.ctx.new_page()
        self.page.on('console', lambda m: self.erros.append(m.text) if m.type == 'error' else None)
        self.page.on('pageerror', lambda e: self.erros.append(f'pageerror: {e}'))

    def _rota(self, route):
        req = route.request
        url = req.url
        if url.startswith(f'http://localhost:{PORTA}/') or url.startswith(f'http://127.0.0.1:{PORTA}/') or url.startswith('data:'):
            return route.continue_()
        if url.startswith('https://projeto-de-teste.invalid/'):
            caminho = url.split('.invalid', 1)[1].split('?')[0]
            if caminho == '/auth/v1/verify' and req.method == 'POST':
                corpo = req.post_data_json or {}
                qual = 'outro'
                if corpo.get('type') == 'recovery':
                    qual = {TOKEN_BOM: 'bom', TOKEN_VENCIDO: 'vencido'}.get(corpo.get('token_hash'), 'outro')
                self.verifies.append(qual)
                self.ordem.append('verify')
                if qual != 'bom':
                    return route.fulfill(status=403, content_type='application/json', body=json.dumps(
                        {'code': 403, 'error_code': 'otp_expired', 'msg': 'Email link is invalid or has expired'}))
                agora = int(time.time())
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({
                    'access_token': jwt_inventado(agora), 'refresh_token': 'rt-inventado', 'token_type': 'bearer',
                    'expires_in': 3600, 'expires_at': agora + 3600, 'user': CONTA}))
            if caminho == '/auth/v1/user':
                if req.method == 'PUT':
                    corpo = req.post_data_json or {}
                    self.ordem.append('put')
                    self.puts.append(corpo)
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps(CONTA))
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(CONTA))
            if caminho == '/auth/v1/token':
                return route.fulfill(status=400, content_type='application/json', body=json.dumps({'error': 'invalid_grant'}))
            if caminho.startswith('/rest/v1/'):
                return route.fulfill(status=200, content_type='application/json', body='[]')
            return route.fulfill(status=200, content_type='application/json', body='{}')
        # qualquer outro destino de fora: nao sai para a rede
        self.fora.append(url)
        return route.fulfill(status=200, content_type='application/json', body='{}')

    def abrir(self, hash_=''):
        self.page.goto(BASE + hash_)

    def fechar(self):
        self.ctx.close()

    def sem_rolagem_lateral(self, nome):
        r = self.page.evaluate('({sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth})')
        confere(r['sw'] <= r['iw'] and r['bw'] <= r['iw'], f'{nome}: vaza na horizontal ({r})')

    def fim(self, nome):
        confere(not self.erros, f'{nome}: erro de console: {self.erros[:3]}')


def ver(page, texto, ms=4000):
    try:
        page.get_by_text(texto, exact=True).first.wait_for(state='visible', timeout=ms)
        return True
    except Exception:
        return False


def tela_nova_senha(page, ms=4000):
    try:
        page.get_by_role('heading', name='Nova senha', exact=True).wait_for(state='visible', timeout=ms)
        return True
    except Exception:
        return False


def no_app(page, ms=4000):
    try:
        page.locator('.casca').wait_for(state='visible', timeout=ms)
        return True
    except Exception:
        return False


def foto(page, nome):
    os.makedirs(FOTOS, exist_ok=True)
    caminho = os.path.join(FOTOS, nome + '.png')
    page.screenshot(path=caminho)
    return caminho


def preencher(page, nova, repetida):
    page.get_by_label('Nova senha (mínimo 6 caracteres)').fill(nova)
    page.get_by_label('Repita a nova senha').fill(repetida)


def dados_do_storage(page):
    return page.evaluate('Object.fromEntries(Object.entries(sessionStorage))')


def cenario_troca(browser, largura):
    nome = f'troca-{largura}'
    print(f'[{nome}] senhas diferentes, curta, certa (toque duplo), Continuar')
    token = jwt_inventado(int(time.time()))
    c = Cenario(browser, largura)
    try:
        c.abrir(hash_recovery(token))
        confere(tela_nova_senha(c.page), f'{nome}: "Nova senha" nao apareceu em 4 s')
        c.page.wait_for_timeout(600)
        st = dados_do_storage(c.page)
        confere(st.get('nova-senha') == '1', f'{nome}: marcador sessionStorage["nova-senha"] != "1" ({st.keys()})')
        confere(all(token not in str(v) for v in st.values()), f'{nome}: o token do endereco apareceu no sessionStorage')
        c.sem_rolagem_lateral(nome)
        if largura == 320:
            foto(c.page, 'nova-senha-320')
        else:
            foto(c.page, 'nova-senha-390')

        preencher(c.page, 'senha-nova-123', 'senha-nova-124')
        c.page.get_by_role('button', name='Salvar a nova senha').click()
        confere(ver(c.page, 'As duas senhas não são iguais.', 1500), f'{nome}: faltou "As duas senhas nao sao iguais."')
        preencher(c.page, 'abcde', 'abcde')
        c.page.get_by_role('button', name='Salvar a nova senha').click()
        confere(ver(c.page, 'A senha precisa ter pelo menos 6 caracteres.', 1500), f'{nome}: faltou o aviso de 5 letras')
        c.page.wait_for_timeout(300)
        confere(len(c.puts) == 0, f'{nome}: senha errada mandou PUT ({len(c.puts)})')
        if largura == 320:
            foto(c.page, 'nova-senha-erro-320')

        preencher(c.page, SENHA, SENHA)
        c.page.get_by_role('button', name='Salvar a nova senha').dblclick()
        confere(ver(c.page, 'Senha alterada.', 3000), f'{nome}: faltou "Senha alterada."')
        c.page.wait_for_timeout(300)
        confere(len(c.puts) == 1, f'{nome}: esperava exatamente 1 PUT, vieram {len(c.puts)}')
        confere(bool(c.puts) and c.puts[0].get('password') == SENHA, f'{nome}: o PUT nao levou a senha digitada')
        confere('nova-senha' not in dados_do_storage(c.page), f'{nome}: marcador continuou depois de salvar')
        if largura == 320:
            foto(c.page, 'senha-alterada-320')
        c.page.get_by_role('button', name='Continuar').click()
        confere(no_app(c.page), f'{nome}: Continuar nao levou ao app')
        c.sem_rolagem_lateral(nome + ' (app)')
        c.fim(nome)
    finally:
        c.fechar()


def cenario_agora_nao(browser, largura):
    nome = f'agora-nao-{largura}'
    print(f'[{nome}] recarga do service worker, Agora nao, outra recarga')
    token = jwt_inventado(int(time.time()))
    c = Cenario(browser, largura)
    try:
        c.abrir(hash_recovery(token))
        confere(tela_nova_senha(c.page), f'{nome}: "Nova senha" nao apareceu')
        c.page.wait_for_timeout(600)
        confere(c.page.evaluate('location.hash') in ('', '#'), f'{nome}: o hash nao foi limpo antes da recarga (a recarga nao testaria o marcador)')
        c.page.reload()
        confere(tela_nova_senha(c.page), f'{nome}: depois da recarga "Nova senha" nao voltou')
        st = dados_do_storage(c.page)
        confere(st.get('nova-senha') == '1', f'{nome}: marcador nao ficou "1" na recarga')
        confere(all(token not in str(v) for v in st.values()), f'{nome}: token no sessionStorage')
        c.page.get_by_role('button', name='Agora não').click()
        confere(no_app(c.page), f'{nome}: Agora nao nao levou ao app')
        confere(len(c.puts) == 0, f'{nome}: Agora nao mandou PUT')
        confere('nova-senha' not in dados_do_storage(c.page), f'{nome}: marcador nao saiu com Agora nao')
        c.page.reload()
        confere(no_app(c.page), f'{nome}: depois de Agora nao e recarga, nao e o app')
        confere(not tela_nova_senha(c.page, 500), f'{nome}: Nova senha voltou depois de Agora nao')
        confere('nova-senha' not in dados_do_storage(c.page), f'{nome}: marcador voltou')
        confere(len(c.puts) == 0, f'{nome}: PUT inesperado')
        c.fim(nome)
    finally:
        c.fechar()


def cenario_vencido_sem_sessao(browser, largura):
    nome = f'vencido-sem-sessao-{largura}'
    print(f'[{nome}] link vencido no login')
    c = Cenario(browser, largura)
    try:
        c.abrir(HASH_VENCIDO)
        confere(ver(c.page, MSG_VENCIDO), f'{nome}: o login nao mostrou o aviso de link vencido')
        confere(c.page.get_by_role('button', name='Entrar', exact=True).is_visible(), f'{nome}: nao e a tela de login')
        confere('error=' not in c.page.evaluate('location.hash'), f'{nome}: o #error= continua no endereco')
        c.sem_rolagem_lateral(nome)
        foto(c.page, f'vencido-sem-sessao-{largura}')
        c.page.reload()
        c.page.wait_for_timeout(600)
        confere(not ver(c.page, MSG_VENCIDO, 500), f'{nome}: o aviso voltou ao recarregar')
        c.fim(nome)
    finally:
        c.fechar()


def cenario_vencido_com_sessao(browser, largura):
    nome = f'vencido-com-sessao-{largura}'
    print(f'[{nome}] link vencido com login aberto')
    c = Cenario(browser, largura, sessao=True)
    try:
        c.abrir(HASH_VENCIDO)
        confere(no_app(c.page), f'{nome}: nao abriu o app com a sessao guardada')
        confere(ver(c.page, MSG_VENCIDO), f'{nome}: o app nao mostrou o aviso no alto')
        topo = c.page.locator('.conteudo > p.erro-texto')
        confere(topo.count() == 1, f'{nome}: o aviso nao esta no alto de .conteudo')
        confere('error=' not in c.page.evaluate('location.hash'), f'{nome}: o #error= continua no endereco')
        c.sem_rolagem_lateral(nome)
        foto(c.page, f'vencido-com-sessao-{largura}')
        # Voltar a aba: o Supabase recupera a sessao que ja havia e manda SIGNED_IN; o aviso tem de ficar.
        c.page.evaluate("window.dispatchEvent(new Event('visibilitychange'))")
        c.page.wait_for_timeout(1200)
        confere(c.page.locator('.conteudo > p.erro-texto').count() == 1,
                f'{nome}: o aviso sumiu quando o Supabase recuperou a sessao ao voltar a aba')
        c.page.evaluate("location.hash = '#/hoje'")
        c.page.wait_for_timeout(500)
        confere(not ver(c.page, MSG_VENCIDO, 500), f'{nome}: o aviso continuou depois de trocar de rota')
        # Sair de verdade (o logout do Supabase de mentira responde 200): o login nao pode herdar o aviso.
        c.page.get_by_role('button', name='Abrir menu').click()
        c.page.get_by_role('button', name='Sair').click()
        try:
            c.page.get_by_role('button', name='Entrar', exact=True).wait_for(state='visible', timeout=4000)
        except Exception:
            reprovar(f'{nome}: depois de Sair nao apareceu o login')
        confere(not ver(c.page, MSG_VENCIDO, 500), f'{nome}: o login mostrou o aviso de link vencido depois de Sair')
        c.fim(nome)
    finally:
        c.fechar()


def sem_token_no_endereco(page):
    return 'token_hash' not in page.evaluate('location.hash')


def token_guardado(page, token):
    return page.evaluate(
        "(t) => [localStorage, sessionStorage].some((s) => Object.entries(s).some(([k, v]) => k.includes(t) || String(v).includes(t)))",
        token)


def cenario_link_da_administracao(browser, largura):
    """(a) abrir sem login: Nova senha e nenhum verify; (d) recarregar: continua; (b) Salvar com toque duplo: um verify e um PUT."""
    nome = f'link-{largura}'
    print(f'[{nome}] link da administracao (token_hash): abrir, recarregar, salvar com toque duplo')
    c = Cenario(browser, largura)
    try:
        c.abrir(hash_do_link(TOKEN_BOM))
        confere(tela_nova_senha(c.page), f'{nome}: "Nova senha" nao apareceu em 4 s sem login')
        c.page.wait_for_timeout(2000)
        confere(tela_nova_senha(c.page, 500), f'{nome}: a tela Nova senha foi trocada por outra')
        confere(not c.verifies, f'{nome}: abrir o link mandou {len(c.verifies)} verify (a previa do WhatsApp gastaria o link)')
        confere(not sem_token_no_endereco(c.page), f'{nome}: o # do link saiu antes de salvar (a recarga perderia a tela)')
        confere(not token_guardado(c.page, TOKEN_BOM), f'{nome}: o token do link foi guardado no armazenamento')
        c.sem_rolagem_lateral(nome)
        foto(c.page, f'link-{largura}')
        c.page.reload()
        confere(tela_nova_senha(c.page), f'{nome}: depois de recarregar "Nova senha" nao voltou')
        c.page.wait_for_timeout(800)
        confere(not c.verifies, f'{nome}: recarregar mandou verify')
        preencher(c.page, SENHA, SENHA)
        c.page.get_by_role('button', name='Salvar a nova senha').dblclick()
        confere(ver(c.page, 'Senha alterada.', 4000), f'{nome}: faltou "Senha alterada."')
        c.page.wait_for_timeout(400)
        print(f'  pedidos ao Auth no Salvar: {" > ".join(c.ordem)}')
        confere(c.verifies == ['bom'], f'{nome}: o Salvar devia mandar um verify com o token do link ({c.verifies})')
        confere(c.ordem == ['verify', 'put'], f'{nome}: esperava um verify e depois um PUT ({c.ordem})')
        confere(bool(c.puts) and c.puts[0].get('password') == SENHA, f'{nome}: o PUT nao levou a senha digitada')
        confere(sem_token_no_endereco(c.page), f'{nome}: o token_hash continua no endereco depois de salvar')
        confere(not token_guardado(c.page, TOKEN_BOM), f'{nome}: o token do link foi guardado no armazenamento')
        if largura == 320:
            foto(c.page, 'link-senha-alterada-320')
        c.page.get_by_role('button', name='Continuar').click()
        confere(no_app(c.page), f'{nome}: Continuar nao levou ao app')
        c.fim(nome)
    finally:
        c.fechar()


def cenario_link_vencido(browser, largura):
    """(c) link vencido ou ja usado: o aviso na tela Nova senha, nenhum PUT, o # sai, Ir para o login leva ao login."""
    nome = f'link-vencido-{largura}'
    print(f'[{nome}] link da administracao vencido: aviso ao salvar, nenhum PUT')
    c = Cenario(browser, largura)
    try:
        c.abrir(hash_do_link(TOKEN_VENCIDO))
        confere(tela_nova_senha(c.page), f'{nome}: "Nova senha" nao apareceu em 4 s')
        confere(not c.verifies, f'{nome}: abrir o link vencido mandou verify')
        preencher(c.page, SENHA, SENHA)
        c.page.get_by_role('button', name='Salvar a nova senha').dblclick()
        confere(ver(c.page, MSG_VENCIDO, 4000), f'{nome}: o link vencido nao mostrou o aviso ao salvar')
        c.page.wait_for_timeout(400)
        confere(c.verifies == ['vencido'], f'{nome}: o link vencido devia mandar um verify so ({len(c.verifies)})')
        confere(not c.puts, f'{nome}: o link vencido mandou {len(c.puts)} PUT com a senha')
        confere(sem_token_no_endereco(c.page), f'{nome}: depois do link vencido o token_hash continua no endereco')
        c.sem_rolagem_lateral(nome)
        foto(c.page, f'link-vencido-{largura}')
        c.page.get_by_role('button', name='Ir para o login').click()
        try:
            c.page.get_by_role('button', name='Entrar', exact=True).wait_for(state='visible', timeout=4000)
        except Exception:
            reprovar(f'{nome}: "Ir para o login" nao levou ao login')
        confere(not c.puts and c.verifies == ['vencido'], f'{nome}: pedido inesperado ao Auth')
        # O navegador anota no console o 403 que o Supabase de mentira devolveu ao verify (o mesmo do Supabase de verdade com o link
        # vencido): e a resposta esperada, nao erro do app. Sai uma linha dessas por verify vencido; qualquer outro erro continua valendo.
        esperado = 'Failed to load resource: the server responded with a status of 403'
        for _ in c.verifies:
            for i, e in enumerate(c.erros):
                if e.startswith(esperado):
                    del c.erros[i]
                    break
        c.fim(nome)
    finally:
        c.fechar()


def cenario_link_agora_nao(browser, largura):
    """(e) Agora nao sem salvar: o # sai, nada vai ao Auth, recarregar nao reabre a tela."""
    nome = f'link-agora-nao-{largura}'
    print(f'[{nome}] link da administracao: Agora nao sem salvar')
    c = Cenario(browser, largura)
    try:
        c.abrir(hash_do_link(TOKEN_BOM))
        confere(tela_nova_senha(c.page), f'{nome}: "Nova senha" nao apareceu em 4 s')
        c.page.get_by_role('button', name='Agora não').click()
        try:
            c.page.get_by_role('button', name='Entrar', exact=True).wait_for(state='visible', timeout=4000)
        except Exception:
            reprovar(f'{nome}: Agora nao, sem login, nao levou ao login')
        confere(sem_token_no_endereco(c.page), f'{nome}: depois de Agora nao o token_hash continua no endereco')
        c.page.reload()
        c.page.wait_for_timeout(800)
        confere(not tela_nova_senha(c.page, 500), f'{nome}: Nova senha voltou depois de Agora nao e recarga')
        confere(not c.verifies and not c.puts, f'{nome}: Agora nao mandou pedido ao Auth')
        c.fim(nome)
    finally:
        c.fechar()


def cenario_rota_sem_sessao(browser, largura):
    nome = f'hoje-sem-sessao-{largura}'
    print(f'[{nome}] #/hoje sem sessao nao mostra aviso')
    c = Cenario(browser, largura)
    try:
        c.abrir('#/hoje')
        c.page.get_by_role('button', name='Entrar', exact=True).wait_for(state='visible', timeout=4000)
        confere(not ver(c.page, MSG_VENCIDO, 500), f'{nome}: mostrou o aviso sem o link vencido')
        c.fim(nome)
    finally:
        c.fechar()


def main():
    env = dict(os.environ, VITE_SUPABASE_URL='https://projeto-de-teste.invalid', VITE_SUPABASE_ANON_KEY='chave-de-teste')
    npx = shutil.which('npx.cmd') or shutil.which('npx')
    proc = subprocess.Popen([npx, 'vite', '--port', str(PORTA), '--strictPort'], cwd=RAIZ, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        esperar_porta(proc)
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='msedge', headless=True)
            try:
                for largura in (390, 320):
                    cenario_troca(browser, largura)
                    cenario_agora_nao(browser, largura)
                    cenario_vencido_sem_sessao(browser, largura)
                    cenario_vencido_com_sessao(browser, largura)
                    cenario_rota_sem_sessao(browser, largura)
                    cenario_link_da_administracao(browser, largura)
                    cenario_link_vencido(browser, largura)
                    cenario_link_agora_nao(browser, largura)
            finally:
                browser.close()
    finally:
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if falhas:
        print(f'\n{len(falhas)} reprovacao(oes).')
        return 1
    print('\nTudo certo. Fotos em', FOTOS)
    return 0


if __name__ == '__main__':
    sys.exit(main())
