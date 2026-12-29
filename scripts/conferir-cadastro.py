"""Confere que nada fica por cima dos campos ao cadastrar uma questao (Edge sem janela).

Sobe o Vite na porta 5393 em modo local (sem Supabase; dados inventados), abre o formulario com o cronometro rodando e
com uma pausa longa (o Mentor quer falar), em quatro tamanhos, foca cada campo e olha o que esta em cima dele.
As portas 5331 e 9345 sao do `npm run navegar`; a 5391, do conferir-nova-senha.py.

Uso: py scripts/conferir-cadastro.py [pasta-das-fotos]
Sai com 0 se tudo passou, 1 se algo reprovou. Leva cerca de 1 minuto.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

PORTA = 5393
BASE = f'http://localhost:{PORTA}/'
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOTOS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(RAIZ, 'capturas', 'cadastro')
# 390x480 e 1180x430: a tela que sobra com o teclado aberto (celular em pe e tablet deitado).
TAMANHOS = [('celular', 390, 844), ('celular-teclado', 390, 480), ('tablet', 820, 1180), ('tablet-teclado', 1180, 430)]
FORMULARIO = '#/questao-nova'
MENTOR = json.dumps({'nivel': 2, 'escolhido': True, 'almocoMin': 60, 'jantaMin': 45, 'notificar': False})

falhas = []


def confere(cond, msg):
    if not cond:
        falhas.append(msg)
        print('  REPROVADO:', msg)


def esperar_porta(proc, segundos=40):
    fim = time.time() + segundos
    while time.time() < fim:
        if proc.poll() is not None:
            raise RuntimeError(f'o Vite nao subiu (porta {PORTA} ocupada?)')
        for familia, endereco in ((socket.AF_INET, '127.0.0.1'), (socket.AF_INET6, '::1')):
            with socket.socket(familia, socket.SOCK_STREAM) as s:
                s.settimeout(0.5)
                if s.connect_ex((endereco, PORTA)) == 0:
                    return
        time.sleep(0.3)
    raise RuntimeError('o Vite demorou demais para subir')


def cronometro(pausado):
    agora = int(time.time() * 1000)
    return json.dumps({
        'plano_id': None, 'disciplina_id': None, 'assunto_id': None, 'materia': 'Direito Processual Civil', 'tipo': 'questoes',
        'iniciadoEm': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'rodandoDesde': None if pausado else agora,
        'acumuladoMs': 3042000, 'pausadoEm': agora - 26 * 60000 if pausado else None})


# Para cada campo: o que esta em cima dele em tres alturas (so as que cabem na tela).
COBERTOS = """() => {
  const fixos = '.barra-cronometro, .barra-inferior, .recado-mentor, .topo';
  const saida = [];
  const campos = [...document.querySelectorAll('.pagina-form input, .pagina-form textarea, .pagina-form select')];
  for (const e of campos) {
    e.focus();
    const r = e.getBoundingClientRect();
    const alturas = [r.top + 4, (r.top + r.bottom) / 2, r.bottom - 4].filter((y) => y > 0 && y < innerHeight);
    const nome = e.id || e.placeholder || e.closest('label')?.firstChild?.textContent || e.tagName;
    if (!alturas.length) saida.push(nome + ': fora da tela mesmo com o foco');
    for (const y of alturas) {
      const cima = document.elementFromPoint(r.left + r.width / 2, y)?.closest(fixos);
      if (cima) { saida.push(nome + ': embaixo de .' + cima.className.replaceAll(' ', '.')); break; }
    }
  }
  return { campos: campos.length, cobertos: saida };
}"""


def abrir(browser, largura, altura, pausado):
    ctx = browser.new_context(viewport={'width': largura, 'height': altura}, has_touch=True)
    ctx.add_init_script(f"""if (!sessionStorage.preparado) {{
      sessionStorage.preparado = '1';
      localStorage.setItem('revisemais:cronometro', {json.dumps(cronometro(pausado))});
      localStorage.setItem('revisemais:mentor', {json.dumps(MENTOR)});
    }}""")
    page = ctx.new_page()
    page.erros = []
    page.on('pageerror', lambda e: page.erros.append(str(e)))
    page.goto(BASE + FORMULARIO)
    page.wait_for_selector('.pagina-form textarea')
    page.wait_for_timeout(700)  # o Mentor confere a pausa ao abrir
    return ctx, page


def cenario_campos(browser, nome, largura, altura, pausado):
    rotulo = f"{nome} {largura}x{altura}, {'pausa longa' if pausado else 'relogio rodando'}"
    print(f'[{rotulo}]')
    ctx, page = abrir(browser, largura, altura, pausado)
    try:
        page.evaluate('scrollTo(0, 0)')
        relogio = page.locator('.barra-cronometro')
        confere(relogio.count() == 1 and relogio.bounding_box()['y'] < altura, f'{rotulo}: o relogio nao aparece no alto do formulario')
        r = page.evaluate(COBERTOS)
        confere(r['campos'] >= 6, f"{rotulo}: so {r['campos']} campos no formulario (a conferencia nao valeria)")
        for c in r['cobertos']:
            confere(False, f'{rotulo}: {c}')
        page.locator('.pagina-form textarea').first.focus()
        page.wait_for_timeout(150)
        page.screenshot(path=os.path.join(FOTOS, f"{nome}-{'pausa' if pausado else 'rodando'}.png"))
        if largura < 1024:
            confere(not page.locator('.barra-inferior').is_visible(), f'{rotulo}: o menu de baixo continua com o campo em uso')
            page.evaluate('document.activeElement.blur()')
            confere(page.locator('.barra-inferior').is_visible(), f'{rotulo}: o menu de baixo nao voltou')
        confere(not page.erros, f'{rotulo}: erro na pagina: {page.erros[:1]}')
    finally:
        ctx.close()


def cenario_relogio(browser):
    print('[relogio] pausa e continua no alto do formulario')
    ctx, page = abrir(browser, 390, 844, False)
    try:
        rodando = "() => JSON.parse(localStorage.getItem('revisemais:cronometro')).rodandoDesde"
        confere(page.evaluate(rodando) is not None, 'relogio: nao estava rodando')
        page.locator('.barra-cronometro button[aria-label="Pausar"]').click()
        confere(page.evaluate(rodando) is None, 'relogio: o botao Pausar nao pausou')
        page.locator('.barra-cronometro button[aria-label="Continuar"]').click()
        confere(page.evaluate(rodando) is not None, 'relogio: o botao Continuar nao continuou')
    finally:
        ctx.close()


def cenario_recado(browser):
    print('[recado] o Mentor espera sair do formulario e fala logo depois')
    ctx, page = abrir(browser, 390, 844, True)
    try:
        confere(page.locator('.recado-mentor').count() == 0, 'recado: o Mentor falou por cima do formulario')
        page.evaluate("location.hash = '#/hoje'")
        try:
            page.wait_for_selector('.recado-mentor', timeout=35000)
        except Exception:
            confere(False, 'recado: o Mentor nao falou depois de sair do formulario')
        confere(page.locator('.barra-cronometro').count() == 1, 'recado: a barra do cronometro nao voltou na Hoje')
    finally:
        ctx.close()


def cenario_compartilhar(browser):
    print('[compartilhar] trocar pelo texto novo nao leva nada da questao anterior')
    ctx, page = abrir(browser, 390, 844, False)
    try:
        page.locator('#questao-texto').fill('Questao antiga?\na) um\nb) dois\nc) tres\nd) quatro\nmarquei a, certa b')
        antes = [c for c in page.locator('.pagina-form textarea').all() if c.get_attribute('id') != 'questao-texto']
        antes[0].fill('O que estudei sobre a antiga')
        page.evaluate("location.hash = '#/questao-nova?texto=' + encodeURIComponent('Questao nova, so o enunciado')")
        aviso = page.locator('.aviso-edital', has_text='Chegou outra')
        aviso.wait_for(timeout=5000)
        confere(page.locator('#questao-texto').input_value().startswith('Questao antiga'), 'compartilhar: trocou o texto sem perguntar')
        confere('apaga' in aviso.inner_text(), 'compartilhar: nao avisa que trocar apaga o que esta escrito')
        page.screenshot(path=os.path.join(FOTOS, 'compartilhar.png'))
        aviso.locator('button').click()
        confere(page.locator('#questao-texto').input_value() == 'Questao nova, so o enunciado', 'compartilhar: o texto novo nao entrou')
        resto = [c.input_value() for c in page.locator('.pagina-form textarea').all()][1:]
        confere(not any(resto), f'compartilhar: ficou texto da questao anterior: {resto}')
        confere(not page.erros, f'compartilhar: erro na pagina: {page.erros[:1]}')
    finally:
        ctx.close()


def main():
    os.makedirs(FOTOS, exist_ok=True)
    env = dict(os.environ, VITE_SUPABASE_URL='', VITE_SUPABASE_ANON_KEY='')
    npx = shutil.which('npx.cmd') or shutil.which('npx')
    proc = subprocess.Popen([npx, 'vite', '--port', str(PORTA), '--strictPort'], cwd=RAIZ, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        esperar_porta(proc)
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='msedge', headless=True)
            try:
                for nome, largura, altura in TAMANHOS:
                    for pausado in (False, True):
                        cenario_campos(browser, nome, largura, altura, pausado)
                cenario_relogio(browser)
                cenario_compartilhar(browser)
                cenario_recado(browser)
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
