import { randomInt } from 'node:crypto';
import { DomainError } from './domain.js';

// Notinha de encomenda de combo: a dona preenche no Admin e gera a nota
// para enviar à cliente. O número do pedido é aleatório e NUNCA repete:
// cada número é reservado gravando o arquivo dele com allowOverwrite:false;
// se já existir, sorteia outro. As notas ficam guardadas para histórico.
const PREFIX = 'system/notas-encomenda/';

const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const centavos = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100_000_00 ? n : null;
};

export function validarNotaEncomenda(input = {}) {
  const cliente = texto(input.cliente, 80);
  const contato = texto(input.contato, 80);
  const combo = texto(input.combo, 80);
  const detalhes = texto(input.detalhes, 300);
  const cupom = texto(input.cupom, 40).toUpperCase();
  const pagamento = texto(input.pagamento, 40) || 'Pix';
  const entrega = texto(input.entrega, 40);
  const subtotalCents = centavos(input.subtotalCents);
  const descontoCents = centavos(input.descontoCents ?? 0);
  if (!cliente || !combo || !entrega || subtotalCents === null || descontoCents === null
    || descontoCents > subtotalCents) {
    throw new DomainError('invalid_nota_encomenda', 400);
  }
  return {
    cliente, contato, combo, detalhes, cupom, pagamento, entrega,
    subtotalCents, descontoCents, totalCents: subtotalCents - descontoCents,
  };
}

export async function gerarNotaEncomenda({ store, input, sorteio = () => randomInt(100000, 1000000), agora = new Date() }) {
  const dados = validarNotaEncomenda(input);
  for (let tentativa = 0; tentativa < 60; tentativa += 1) {
    const numero = `PP-${sorteio()}`;
    const nota = { numero, ...dados, geradaEm: agora.toISOString() };
    try {
      // Reserva atômica do número: se já existe nota com ele, o Blob recusa.
      await store.putJson(`${PREFIX}${numero}.json`, nota, { allowOverwrite: false });
      return nota;
    } catch (error) {
      if (!/already|exists|conflict/i.test(String(error?.message || error))) throw error;
    }
  }
  throw new DomainError('nota_numero_esgotado', 500);
}

export async function listarNotasEncomenda({ store, limite = 100 }) {
  const paths = await store.listJsonPaths(PREFIX);
  const notas = await Promise.all(paths.map((p) => store.getJson(p).catch(() => null)));
  return notas.filter((n) => n?.numero && !n.excluidaEm)
    .sort((a, b) => Date.parse(b.geradaEm || '') - Date.parse(a.geradaEm || ''))
    .slice(0, limite);
}

// Excluir do histórico sem liberar o número: a nota sai da lista, mas o
// arquivo continua reservando o número para ele nunca repetir.
export async function excluirNotaEncomenda({ store, numero, agora = new Date() }) {
  const limpo = texto(numero, 20).toUpperCase();
  if (!/^PP-\d{6}$/.test(limpo)) throw new DomainError('nota_not_found', 404);
  const path = `${PREFIX}${limpo}.json`;
  const nota = await store.getJson(path).catch(() => null);
  if (!nota?.numero || nota.excluidaEm) throw new DomainError('nota_not_found', 404);
  await store.putJson(path, { ...nota, excluidaEm: agora.toISOString() });
  return { numero: limpo, excluida: true };
}
