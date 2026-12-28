// "Antes de entrar" em cada atração: d = detector de metais, l = locker e bolsa, f = troca com criança e sala da família, c = celular. O que não está aqui aparece como "não confirmado".
// Conferido em 27/12/2026. Fontes: Universal, SeaWorld e Busch Gardens (páginas oficiais), planDisney, TouringPlans, Orlando Informer, Favorite Grampy Travels, Main Street Magic e Theme Park Insider.
(function (root) {
  const swap = 'Tem Child Swap: um adulto espera com a criança e depois troca, sem nova fila. Avise na entrada da fila. Algumas têm Family Room, sala de espera: pergunte ali.';
  const MD = { d: 'Sim. Nada nos bolsos, nem celular nem moeda.', c: 'No locker, não vai com você.' }, LK = 'Locker grátis e obrigatório para bolsa, perto da entrada. Grátis pelo tempo da fila e do passeio.', IN = 'Locker grátis e obrigatório, dentro da fila.';
  const POCKET = 'No bolso fechado. Pochete de fivela costuma ser aceita.', livre = { l: 'Não precisa: a bolsa vai com você, aos seus pés.', c: 'Guardado no bolso ou na bolsa.' };
  const uni = { d: 'Não está entre as que usam.', f: swap, ...livre }, lk = { l: LK, c: POCKET }, bin = { l: 'Não precisa: há um nicho aberto na plataforma para deixar as coisas. Não tem tranca.', c: 'Pode deixar no nicho, por sua conta.' };
  const agua = 'Opcional e pago, cerca de US$ 5 a 6. Dá para levar, mas molha.', seco = 'Leve em capinha à prova d’água ou deixe no locker.';
  const dis = { l: 'Não precisa: a bolsa vai com você.', c: 'Vai com você.' }, bolso = { l: 'Não precisa: a bolsa vai com você, numa rede dentro do carrinho.', c: 'Guardado no bolso ou na rede do carrinho.' }, rs = { f: 'Tem Rider Switch: um adulto espera com a criança e depois troca, sem nova fila. Avise na entrada.' };
  const sw = { l: 'O parque proíbe bolsa, chapéu e celular na maioria das montanhas-russas. Há locker pago perto da entrada, cerca de US$ 5 por 2 h.', c: 'Não pode na maioria das montanhas-russas: deixe no locker.' }, bg = { l: 'Nada solto. Há locker pago na entrada.', c: 'No locker, não vai com você.' };
  root.ANTES = {
    epic: { '*': uni, Stardust: { l: LK + ' Guarde também a pulseira Power-Up.', ...MD }, Monsters: { l: IN, c: POCKET }, Hiccup: lk, Rally: bin, 'Fyre Drill': { l: 'Não tem. Cada barco tem um baú coberto.', c: 'No baú do barco. Molha bastante.' } },
    usf: { '*': uni, Gringotts: lk, 'A Múmia': lk, MIB: lk },
    ioa: { '*': uni, Hulk: { l: LK, ...MD }, VelociCoaster: { l: IN, ...MD }, Hogwarts: lk, Hagrid: lk, 'Dr. Destino': bin, 'River Adv.': { l: agua, c: seco }, Dudley: { l: agua, c: seco }, Popeye: { l: agua + ' O bote tem um compartimento coberto.', c: seco } },
    sea: { '*': { f: 'Visitantes e um guia de 2026 dizem que tem troca de adulto, de graça. O parque não confirma no site: pergunte na entrada.' }, Mako: sw, Manta: sw, Pipeline: sw, 'Penguin Trek': sw, Kraken: sw, 'Ice Breaker': sw },
    bgt: { '*': {}, 'Iron Gwazi': { d: 'Sim, na entrada da fila. Nada nos bolsos.', l: 'Nada solto. Locker grátis por 2 h, no começo da fila.', c: 'No locker, não vai com você.' }, SheiKra: bg, Montu: bg, Tigris: bg, Phoenix: { l: 'Nada solto. O parque diz que pode haver locker grátis por perto.', c: 'Não vai com você.' }, "Cobra's Curse": bg, 'Cheetah Hunt': bg, "Falcon's Fury": bg, Rapids: { l: 'Há locker pago na entrada. Molha bastante.', c: seco } },
    mk: { '*': dis, TRON: { ...rs, l: 'Locker grátis e obrigatório, no meio do caminho, já dentro da atração. Abre com o ingresso ou a MagicBand.', c: 'No locker, se não estiver preso ao corpo.' }, 'Big Thunder': bolso, 'Sete Anões': rs, 'Space Mountain': rs, Tiana: rs, Barnstormer: rs, Speedway: rs },
    ep: { '*': dis, 'Guardiões': { ...rs, l: 'Não é obrigatório: a bolsa vai com você. Há locker grátis perto.' }, "Soarin'": { ...rs, ...bolso, l: 'Não precisa: há uma rede embaixo do assento. Mochila grande fica no chão, ao lado.' }, 'Mission Space': { ...rs, ...bolso }, Frozen: rs, 'Test Track': rs },
    hs: { '*': dis, Muppets: { ...rs, ...bolso }, Slinky: rs, Rise: rs, Falcon: rs, Torre: rs, Saucers: rs, 'Star Tours': rs },
    ak: { '*': dis, Avatar: { ...rs, l: 'Não precisa: há uma prateleira atrás do seu assento.', c: 'Fica na prateleira atrás do assento.' }, Everest: { ...rs, ...bolso }, Kali: { ...rs, l: 'Opcional: o pequeno é grátis por até 2 h. Dá para levar, mas molha muito.', c: seco }, "Na'vi": rs },
  };
})(window);
