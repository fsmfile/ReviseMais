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
            if caminho == '/auth/v1/user':
                if req.method == 'PUT':
                    corpo = req.post_data_json or {}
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
