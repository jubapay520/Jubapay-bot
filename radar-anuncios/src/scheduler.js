// Agendador no servidor (não no navegador), sempre no fuso America/Sao_Paulo:
//  10:00 coleta diária · 10:05 resumo por e-mail/Telegram · 10:30 nova tentativa se a das 10:00 falhou.
// Se o servidor estava desligado às 10:00, faz uma coleta de recuperação ao ligar.
import { getState, setState, getSetting } from './config.js';
import { runCollection, succeededToday, isRunning } from './pipeline.js';
import { sendDigest } from './notify.js';
import { inspectToken } from './meta.js';
import { log, spNow } from './util.js';

const RUN_AT = process.env.RUN_AT || '10:00';
const DIGEST_AT = process.env.DIGEST_AT || '10:05';
const RETRY_AT = process.env.RETRY_AT || '10:30';

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

async function trySendDigest() {
  if (getSetting('digest_channel') === 'nenhum') return;
  try {
    const r = await sendDigest();
    if (r.sent) log.info('Resumo diário enviado.');
  } catch (e) {
    log.error('Resumo diário falhou:', e.message);
    setState('digest_error', { date: spNow().date, error: e.message });
  }
}

async function tick() {
  const now = spNow();
  const mins = now.hour * 60 + now.minute;
  const done = (name) => getState(`sched:${name}`) === now.date;
  const mark = (name) => setState(`sched:${name}`, now.date);

  if (!done('run') && mins >= toMin(RUN_AT) && mins < toMin(RETRY_AT)) {
    mark('run');
    if (!succeededToday() && !isRunning()) {
      log.info(`Coleta agendada (${RUN_AT}).`);
      await runCollection('agendada');
    }
  }
  // Resumo às 10:05 — se a coleta ainda estiver rodando, espera ela terminar.
  if (!done('digest') && mins >= toMin(DIGEST_AT) && !isRunning() && succeededToday()) {
    mark('digest');
    await trySendDigest();
  }
  if (!done('retry') && mins >= toMin(RETRY_AT)) {
    mark('retry');
    if (!succeededToday() && !isRunning()) {
      log.warn(`Nova tentativa automática (${RETRY_AT}).`);
      const r = await runCollection(done('run') ? 'nova-tentativa' : 'recuperação');
      if (r.status !== 'erro') await trySendDigest();
    } else if (!done('digest') && succeededToday()) {
      mark('digest');
      await trySendDigest();
    }
    mark('run');
  }
  // Verifica a validade do token uma vez por dia.
  if (!done('token')) {
    mark('token');
    await inspectToken().catch(() => {});
  }
}

export function startScheduler() {
  log.info(`Agendador ativo: coleta ${RUN_AT}, resumo ${DIGEST_AT}, nova tentativa ${RETRY_AT} (America/Sao_Paulo).`);
  const safeTick = () => tick().catch((e) => log.error('Agendador:', e.message));
  setTimeout(safeTick, 5000);
  return setInterval(safeTick, 30000);
}

export const schedule = { RUN_AT, DIGEST_AT, RETRY_AT };
