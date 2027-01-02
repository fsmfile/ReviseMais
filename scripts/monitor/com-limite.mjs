// Roda um programa com limite de tempo: passou do limite, encerra o programa e tudo o que ele abriu, e sai com 124.
//   node scripts/monitor/com-limite.mjs <segundos> <programa> [argumentos...]
// Por quê: em 28/12/2026 uma checagem ficou 34 minutos parada. O Agendador não começa outra rodada enquanto a anterior
// "está em execução", então uma rodada presa segura o Monitor inteiro.
// Encerra a árvore (taskkill /T no Windows; o grupo de processos no Linux): o rodar.mjs abre outro Node, e um neto vivo seguraria a
// saída que o PowerShell (ou o nuvem.sh) está lendo.
// Igual ao scripts/explicacao/com-limite.mjs do Tô Advogando: mude nos dois.
import { spawn, spawnSync } from 'node:child_process';

const [limite, programa, ...args] = process.argv.slice(2);
const segundos = Number(limite);
if (!programa || !Number.isFinite(segundos) || segundos <= 0) {
  console.error('Uso: node scripts/monitor/com-limite.mjs <segundos> <programa> [argumentos...]');
  process.exit(2);
}

// Fora do Windows (a nuvem, scripts/monitor/nuvem.sh), o filho abre um grupo de processos próprio, para o limite encerrar o grupo
// inteiro: só o kill do filho deixava o neto vivo, segurando a saída.
const grupo = process.platform !== 'win32';
const filho = spawn(programa, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true, detached: grupo });
let passou = false;
const relogio = setTimeout(() => {
  passou = true;
  console.error(`${nomeCurto(programa)} passou de ${segundos} s e foi encerrado.`);
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(filho.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else {
    try {
      process.kill(-filho.pid, 'SIGKILL');
    } catch {
      filho.kill('SIGKILL');
    }
  }
}, segundos * 1000);

function nomeCurto(p) {
  return p.split(/[\\/]/).pop();
}

filho.on('error', (e) => {
  clearTimeout(relogio);
  console.error(`Não deu para abrir ${nomeCurto(programa)}: ${e.code ?? e.message}`);
  process.exitCode = 1;
});
filho.on('exit', (codigo) => {
  clearTimeout(relogio);
  process.exitCode = passou ? 124 : (codigo ?? 1);
});
