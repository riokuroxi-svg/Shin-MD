/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import { economyGate } from "#lib/economy-guard";
import { botJid } from "#serialize";
import { randomInt } from "#lib/random";
import { quickReply, sendInteractive } from "#interactive";
import db from '../../src/services/ginko-db.js';
global.math = global.math || {};

const levels = ['facil', 'dificil'];
const limits = { facil: 50, dificil: 160 };
const rewardRanges = { facil: [1500, 2500], dificil: [4000, 6500] };

const az = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const r2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => String(r2(n));
function mezclar(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const conSigno = (n) => (n >= 0 ? `+ ${n}` : `- ${Math.abs(n)}`);

/** 4 opciones plausibles: la correcta + errores típicos (signo, ±1, ×2…). */
function opcionesPara(valor, preferidas = []) {
  const c = r2(valor);
  const set = new Set([c]);
  // Trampas del tema: el error que cometería quien NO pensó (signo, olvidar
  // el /2, interés simple en vez de compuesto…). Van primero; si no alcanzan
  // o vienen repetidas, completa la baraja de candidatas de siempre.
  for (const v of (preferidas || [])) {
    if (set.size >= 4) break;
    const rv = r2(v);
    if (Number.isFinite(rv) && rv !== c) set.add(rv);
  }
  const candidatas = mezclar([c + 1, c - 1, c + 2, c - 2, -c, c * 2, c / 2, c + 10, c - 10, c + 0.5, c - 0.5, c + az(3, 9), c - az(3, 9), c + az(11, 20), c - az(11, 20)].map(r2));
  for (const v of candidatas) {
    if (set.size >= 4) break;
    if (Number.isFinite(v) && v !== c) set.add(v);
  }
  // Bucle acotado: jamás colgar el proceso aunque el valor venga roto.
  for (let intento = 0; set.size < 4 && intento < 40; intento++) {
    set.add(r2(c + intento + 3));
  }
  // (suficiente con valores finitos, garantizado por generarProblema)
  return mezclar([...set]).map(fmt);
}

const polEval = () => {
  const a = az(2, 6), b = az(1, 9), c0 = az(-9, 9), x = az(2, 6);
  return [`f(x) = ${a}x² + ${b}x ${conSigno(c0)}\nCalcula f(${x}) = ?`, a * x * x + b * x + c0];
};
const linealFraccion = () => {
  const d = pick([2, 3, 4, 5]), n = az(6, 30), x = d * az(1, 5), k = az(2, 15);
  return [`(${n}x)/${d} ${conSigno(k)} = ${n * x / d + k}\nDespeja x:`, x];
};
const porcentaje = () => {
  const p = pick([10, 15, 20, 25, 30, 40, 50, 60, 75, 80, 90]), n = az(2, 30) * 10;
  return [`¿Cuánto es el ${p}% de ${n}?`, p * n / 100];
};
const leyOhm = () => {
  const i = az(2, 12), r = az(3, 25);
  return [`Ley de Ohm: V = I·R\nSi I = ${i} A y R = ${r} Ω, ¿cuánto vale V?`, i * r];
};
const serieGeometrica = () => {
  const a = az(1, 9), r = pick([2, 3, 4]);
  return [`Suma los 4 primeros términos:\n${a} + ${a * r} + ${a * r * r} + ${a * r ** 3}`, a * (1 + r + r * r + r ** 3)];
};
const velocidadMedia = () => {
  const v = az(30, 140), t = az(2, 9);
  return [`Un auto recorre ${v * t} km en ${t} h.\n¿Cuál es su velocidad media (km/h)?`, v];
};
const sumaRaices = () => {
  const r1 = az(2, 15); let r2v = az(2, 15); while (r2v === r1) r2v = az(2, 15);
  return [`x² - ${r1 + r2v}x + ${r1 * r2v} = 0\nSin resolverla: ¿cuánto vale la SUMA de las raíces?`, r1 + r2v];
};

const raizMayor = () => {
  const r1 = az(2, 15); let r2v = az(2, 15); while (r2v === r1) r2v = az(2, 15);
  return [`x² - ${r1 + r2v}x + ${r1 * r2v} = 0\n¿Cuál es la raíz MAYOR?`, Math.max(r1, r2v)];
};
const teoremaResto = () => {
  const a = az(1, 6), b = az(-9, 9), c = az(-9, 9), d = az(-9, 9), k = az(2, 6);
  return [`Al dividir p(x) = ${a}x³ ${conSigno(b)}x² ${conSigno(c)}x ${conSigno(d)}\nentre (x - ${k}), ¿cuál es el resto?`, a * k ** 3 + b * k * k + c * k + d];
};
const sistema2x2 = () => {
  const x = az(5, 40), y = az(2, x - 1);
  return [`Resuelve el sistema:\nx + y = ${x + y}\nx - y = ${x - y}\n¿Cuánto vale x?`, x];
};
const log2 = () => {
  const n = az(5, 12);
  return [`¿Cuánto vale log2(${2 ** n})?`, n];
};
const energiaCinetica = () => {
  const m = az(2, 30), v = az(3, 20);
  return [`Energía cinética: Ec = ½·m·v²\nm = ${m} kg, v = ${v} m/s. ¿Ec (J)?`, 0.5 * m * v * v];
};
const sumaAritmetica = () => {
  const a = az(2, 20), d = az(2, 9), n = az(8, 20);
  return [`Suma de progresión aritmética:\na = ${a}, d = ${d}, n = ${n} términos.`, n * (2 * a + (n - 1) * d) / 2];
};
const volumenPrisma = () => {
  const l = az(3, 15), a = az(3, 15), h = az(3, 15);
  return [`Prisma rectangular ${l} × ${a} × ${h} cm.\n¿Su volumen (cm³)?`, l * a * h];
};
const casosDados = () => {
  const s = pick([5, 6, 7, 8, 9, 10]);
  let casos = 0;
  for (let i = 1; i <= 6; i++) for (let j = 1; j <= 6; j++) if (i + j === s) casos++;
  return [`Lanzas 2 dados justos.\n¿En cuántas de las 36 combinaciones la suma es ${s}?`, casos];
};

const integralPolinomio = () => {
  const a = az(1, 9), b = az(1, 9), L = az(2, 4);
  return [`Integral definida: ∫₀^${L} (${a}x² + ${b}x) dx = ?`, a * L ** 3 / 3 + b * L * L / 2];
};
const derivadaEval = () => {
  const a = az(1, 6), b = az(-5, 9), c = az(-9, 9), k = az(2, 5);
  return [`Sea f(x) = ${a}x³ ${conSigno(b)}x² ${conSigno(c)}x.\nCalcula f'(${k}):`, 3 * a * k * k + 2 * b * k + c];
};
const bernoulli = () => {
  const [k, x] = pick([[2, 0.25], [1, 0.5], [-1, 1], [-2, 1], [3, 0.25], [-3, 1], [2, 1 / 3]]);
  return [`Ecuación de Bernoulli: y' = ${k}y², con y(0) = 1.\nCalcula y(${fmt(x)}):`, 1 / (1 - k * x)];
};
const planoInclinado = () => {
  const m = az(5, 40);
  return [`Bloque de ${m} kg en plano inclinado de 30° (g = 10).\nFuerza paralela al plano (N): F = m·g·sin(30°)`, m * 10 * 0.5];
};
const combinatoria = () => {
  const n = az(7, 12); let k = az(2, 4); if (k >= n) k = 2;
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return [`Hay ${n} libros distintos. ¿De cuántas formas se eligen ${k} sin importar el orden? (C(${n},${k}))`, r];
};
const modulo10 = () => {
  const base = az(2, 9), exp = pick([2024, 2025, 2026, 2048]);
  let r = 1;
  for (let i = 0; i < exp; i++) r = (r * base) % 10;
  return [`Sin calculadora: ¿cuánto vale ${base}^${exp} módulo 10? (solo la última cifra)`, r];
};
const momento = () => {
  const m = az(10, 90), v = az(5, 40);
  return [`Un cuerpo de ${m} kg va a ${v} m/s.\nSu cantidad de movimiento p = m·v es:`, m * v];
};

const integralCubica = () => {
  const a = az(2, 12), b = az(1, 12), c = az(1, 12), L = az(1, 3);
  return [`Integral definida: ∫₀^${L} (${a}x³ + ${b}x² + ${c}x) dx = ?`, a * L ** 4 / 4 + b * L ** 3 / 3 + c * L * L / 2];
};
const bernoulliDificil = () => {
  // Pares con k·x < 1 y lejos del polo (kx = 1 daría Infinity).
  const [k, x] = pick([[2, 0.2], [3, 0.2], [4, 0.2], [2, 0.25], [3, 0.25], [2, 0.4], [3, 0.25], [4, 0.2]]);
  return [`Ecuación de Bernoulli: y' = ${k}y², con y(0) = 1.\nCalcula y(${fmt(x)}):`, 1 / (1 - k * x)];
};
const sistema3x3 = () => {
  const x = az(3, 15), y = az(2, 12), z = az(2, 12);
  return [`Resuelve por sustitución:\nx + y + z = ${x + y + z}\nx + y = ${x + y}\ny + z = ${y + z}\n¿Cuánto vale x?`, x];
};
const serieInfinita = () => {
  const [r, txt] = pick([[0.5, "1/2"], [1 / 3, "1/3"], [0.25, "1/4"], [0.2, "1/5"]]);
  return [`Suma infinita: 1 + ${txt} + ${txt}² + ${txt}³ + …\n¿Cuánto vale?`, 1 / (1 - r)];
};
const caidaLibre = () => {
  const v = pick([20, 30, 40, 50, 60]);
  return [`Un objeto cae desde ${v * v / 20} m (g = 10, sin aire).\n¿Con qué velocidad toca el suelo (m/s)?`, v];
};
const limiteRacional = () => {
  const a = az(2, 9);
  return [`lim x→${a} (x² - ${a * a}) / (x - ${a}) = ?`, 2 * a];
};
const combinatoriaGrande = () => {
  const [n, k] = pick([[12, 5], [14, 6], [15, 4], [11, 5]]);
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return [`Combinaciones: C(${n},${k}) = ¿?`, r];
};
const integralImposible = () => {
  const a = az(4, 16), b = az(2, 14), L = az(2, 3);
  return [`Integral definida: ∫₀^${L} (${a}x³ + ${b}x²) dx = ?`, a * L ** 4 / 4 + b * L ** 3 / 3];
};

const ordenOperaciones = () => {
  const a = az(3, 9), b = az(2, 9), c = az(2, 5);
  return [`Resuelve respetando la jerarquía:\n${a} + ${b} × ${c}² = ?`, a + b * c * c,
    [(a + b) * c * c, a + b * c, a + b * c * c + c]];
};
const descuentoDoble = () => {
  const p = az(2, 10) * 100;
  return [`Una camisa cuesta $${p}. Primero tiene 20% de descuento y, sobre el precio ya rebajado, otro 10%.\n¿Cuánto pagas al final?`, p * 0.8 * 0.9,
    [p * 0.7, p * 0.8, p * 0.9]];
};
const areaTriangulo = () => {
  const b = az(3, 20), h = az(2, 15);
  return [`Triángulo de base ${b} cm y altura ${h} cm.\n¿Su área (cm²)?`, b * h / 2,
    [b * h, b + h, b * h / 4]];
};
const siguienteSucesion = () => {
  const c0 = az(0, 5);
  const term = (k) => k * k + c0;
  return [`Sigue la sucesión:\n${term(1)}, ${term(2)}, ${term(3)}, ${term(4)}, ${term(5)}, …\n¿Cuál sigue?`, term(6),
    [term(5) + 9, term(6) - 2, term(6) + 2]];
};

const sumaCuadradosRaices = () => {
  const r1 = az(2, 12); let r2v = az(2, 12); while (r2v === r1) r2v = az(2, 12);
  return [`x² - ${r1 + r2v}x + ${r1 * r2v} = 0\nSin resolverla del todo: ¿cuánto vale la suma de los CUADRADOS de las raíces?`,
    r1 * r1 + r2v * r2v, [(r1 + r2v) ** 2, Math.abs(r1 - r2v), r1 * r2v]];
};
const pendienteRecta = () => {
  const x1 = az(0, 5), y1 = az(0, 9), dx = az(2, 6);
  const pend = az(2, 5) * (Math.random() < 0.3 ? -1 : 1);
  const x2 = x1 + dx, y2 = y1 + pend * dx;
  return [`Recta por (${x1},${y1}) y (${x2},${y2}).\n¿Cuál es su pendiente?`, pend,
    [r2(1 / pend), pend * dx, y2 - y1]];
};
const interesCompuestoFacil = () => {
  const c = az(2, 20) * 100;
  return [`Capital $${c} al 10% anual compuesto.\n¿Cuánto hay tras 2 años (monto total)?`, c * 1.21,
    [c * 1.2, c * 1.1, c * 1.01]];
};
const velocidadEncuentro = () => {
  const v1 = az(40, 100), v2 = az(40, 100), t = az(2, 5);
  const d = (v1 + v2) * t;
  return [`Dos autos separados por ${d} km avanzan uno hacia el otro a ${v1} y ${v2} km/h.\n¿En cuántas horas se encuentran?`, t,
    [r2(d / v1), v1 + v2, t + 1]];
};

const limiteCubico = () => {
  const a = az(2, 9);
  return [`lim x→${a} (x³ - ${a ** 3}) / (x - ${a}) = ?`, 3 * a * a, [a * a, 2 * a, a ** 3]];
};
const derivadaProducto = () => {
  const a = az(1, 5), b = az(-5, 9), c = az(1, 5), d = az(-9, 9), k = az(2, 5);
  return [`Sea f(x) = (${a}x ${conSigno(b)})(${c}x ${conSigno(d)}).\nCalcula f'(${k}):`,
    a * (c * k + d) + c * (a * k + b), [a * c * k, (a * k + b) * (c * k + d), a * (c * k + d)]];
};
const mruvDistancia = () => {
  const v0 = az(5, 30), a = az(2, 8), t = az(3, 8);
  return [`MRUV: v₀=${v0} m/s, a=${a} m/s².\nDistancia recorrida en ${t} s (m):`, v0 * t + 0.5 * a * t * t,
    [v0 * t, 0.5 * a * t, v0 * t + a * t * t]];
};

const bernoulliY0Dos = () => {
  const [k, x] = pick([[1, 0.25], [2, 0.2], [1, 0.4], [2, 0.15]]);
  return [`Ecuación de Bernoulli: y' = ${k}y², con y(0) = 2.\nCalcula y(${fmt(x)}):`, 2 / (1 - 2 * k * x),
    [2 / (1 - k * x), 1 / (1 - 2 * k * x), 2 + 2 * k * x]];
};
const serieAlternada = () => [
  `Suma infinita:\n1 - 1/2 + 1/4 - 1/8 + 1/16 - …\n¿Cuánto vale? (2 decimales)`, 2 / 3, [2, 0.5, 1],
];
const integralSeno = () => [
  `Integral definida: ∫₀^π sen(x) dx = ?`, 2, [0, 3.14, 1],
];

const integralExponencial = () => [
  `Integral definida: ∫₀^1 eˣ dx = ?  (usa e ≈ 2.718)`, 1.718, [2.718, 1, 3.718],
];
const edoExponencial = () => {
  const y0 = az(2, 5);
  return [`Ecuación: y' = y, con y(0) = ${y0}.\nCalcula y(1) (usa e ≈ 2.718):`, r2(y0 * 2.718),
    [y0, 2.718, y0 + 2.718]];
};
const limiteExponencial = () => [
  `lim x→0 (eˣ - 1)/x = ?`, 1, [0, 2.718, 0.5],
];
const probMonedaCasos = () => {
  const n = pick([4, 5, 6]);
  const k = Math.floor(n / 2);
  let casos = 1;
  for (let i = 1; i <= k; i++) casos = casos * (n - k + i) / i;
  return [`Lanzas una moneda justa ${n} veces.\n¿En cuántos casos sale exactamente ${k} caras? (cuenta los casos, no la probabilidad)`,
    casos, [2 ** (n - 1), casos * 2, n]];
};

const calorEspecifico = () => {
  const m = az(2, 8), c = pick([4200, 2100, 900, 450]), dt = az(5, 30);
  const q = m * c * dt;
  return [`Calor sensible: Q = m·c·ΔT\nm = ${m} kg, c = ${c} J/kg·°C, ΔT = ${dt} °C.\n¿Cuánto calor (J)?`, q,
    [m * c, m * dt, q / 10]];
};
const calorLatente = () => {
  const m = az(2, 10);
  return [`Fundir hielo: Q = m·L, con L = 334 kJ/kg.\n¿Cuántos kJ para fundir ${m} kg de hielo a 0 °C?`, m * 334,
    [334, m * 33.4, m + 334]];
};
const densidadObjeto = () => {
  const d = az(2, 9), v = az(4, 30), m = d * v;
  return [`Un objeto de ${m} g ocupa ${v} cm³.\n¿Cuál es su densidad (g/cm³)?`, d,
    [v, m - v, d * 2]];
};
const empujeArquimedes = () => {
  const v = az(3, 30);
  return [`Un objeto desplaza ${v} litros de agua.\nEl empuje que recibe (N) es aproximadamente:`, v * 10,
    [v, v * 100, v * 10 + v]];
};
const presionHidraulica = () => {
  const h = az(1, 10);
  return [`Presión hidrostática: P = ρ·g·h\nρ = 1000 kg/m³, g = 10, a ${h} m de profundidad.\nP (Pa) = ?`, 10000 * h,
    [1000 * h, 10 * h, 10000]];
};
const gasIdealVolumen = () => {
  const n = az(1, 4), pres = pick([1, 2, 4]);
  const vol = n * 0.082 * 300 / pres;
  return [`Gas ideal: V = n·R·T/P\nn = ${n} mol, R = 0.082, T = 300 K, P = ${pres} atm.\nV (L) = ?`, r2(vol),
    [r2(n * 0.082 * 300), r2(n * 300 / pres), r2(vol * 2)]];
};
const calorCambioEstado = () => {
  const m = az(1, 5);
  return [`Calentar hielo de ${m} kg desde -10 °C hasta agua a 10 °C.\nDatos (kJ/kg): calentar hielo 2.1/°C · fundir 334 · calentar agua 4.2/°C.\nCalor total (kJ) = ?`,
    m * (2.1 * 10 + 334 + 4.2 * 10), [m * 334, m * 42, m * (334 + 42)]];
};
const edoCuadratica = () => {
  const c = az(1, 9), t = az(2, 6);
  return [`Ecuación diferencial: dy/dx = 2x, con y(0) = ${c}.\nCalcula y(${t}):`, c + t * t,
    [c + 2 * t, t * t, c + t * (t / 2)]];
};
const bacteriasDuplican = () => {
  const n0 = az(2, 18) * 50;
  return [`Una colonia de ${n0} bacterias se duplica cada hora.\n¿Cuántas hay tras 3 horas?`, n0 * 8,
    [n0 * 6, n0 * 3, n0 * 4]];
};
const velocidadMediaTramos = () => {
  const sa = az(30, 90), sb = az(30, 90), ta = az(1, 4), tb = az(1, 4);
  const dist = sa * ta + sb * tb, tiempo = ta + tb;
  return [`Recorres ${sa * ta} km en ${ta} h y luego ${sb * tb} km en ${tb} h.\nVelocidad media de todo el viaje (km/h):`,
    r2(dist / tiempo), [r2((sa + sb) / 2), sa, r2(dist / ta)]];
};
const discriminanteCuadratica = () => {
  const r1 = az(2, 12); let r2v = az(2, 12); while (r2v === r1) r2v = az(2, 12);
  return [`x² - ${r1 + r2v}x + ${r1 * r2v} = 0\n¿Cuánto vale el discriminante b² − 4c?`, (r1 - r2v) ** 2,
    [(r1 + r2v) ** 2, r1 + r2v, r1 * r2v]];
};
const areaCoronaCircular = () => {
  const rIn = az(2, 8), rOut = rIn + az(2, 7);
  return [`Corona circular (anillo) de radio exterior ${rOut} cm e interior ${rIn} cm.\nÁrea (cm², usa π = 3.14):`,
    r2(3.14 * (rOut * rOut - rIn * rIn)), [r2(3.14 * rOut * rOut), r2(3.14 * (rOut - rIn) ** 2), r2(3.14 * (rOut * rOut + rIn * rIn))]];
};
const volumenCilindro = () => {
  const r = az(2, 12), h = az(3, 20);
  return [`Cilindro de radio ${r} cm y altura ${h} cm.\nVolumen (cm³, usa π = 3.14):`, r2(3.14 * r * r * h),
    [r2(2 * 3.14 * r * h), r2(3.14 * r * h), r2(3.14 * r * r)]];
};
const promedioPonderadoNotas = () => {
  const n1 = az(10, 20) * 5, n2 = az(10, 20) * 5;
  return [`Nota parcial vale 30% y examen final 70%.\nParcial ${n1}, final ${n2}. ¿Nota final ponderada?`,
    r2(n1 * 0.3 + n2 * 0.7), [r2((n1 + n2) / 2), n1, n2]];
};
const conversionKmHs = () => {
  const kmh = pick([36, 54, 72, 90, 108, 126, 144, 180]);
  return [`Un auto va a ${kmh} km/h.\n¿Cuánto es eso en m/s?`, kmh / 3.6,
    [r2(kmh * 3.6), kmh / 2, kmh - 10]];
};

const bernoulliY0Tres = () => {
  const [k, x] = pick([[1, 0.2], [1, 0.25], [2, 0.1], [1, 0.1]]);
  return [`Ecuación de Bernoulli: y' = ${k}y², con y(0) = 3.\nCalcula y(${fmt(x)}):`, 3 / (1 - 3 * k * x),
    [3 / (1 - k * x), 3 + 3 * k * x, r2(1 / (1 - 3 * k * x))]];
};
const enfriamientoNewton = () => {
  const t0 = az(60, 100);
  return [`Ley de enfriamiento: T' = -(T - 20), con T(0) = ${t0} °C.\nCalcula T(1) (usa e ≈ 2.718):`,
    r2(20 + (t0 - 20) / 2.718), [r2(t0 / 2.718), t0 - 20, r2(20 + (t0 - 20) * 2.718)]];
};
const edoDecaimiento = () => {
  const y0 = az(50, 400);
  return [`Ecuación: y' = -2y, con y(0) = ${y0}.\nCalcula y(1) (usa e² ≈ 7.389):`, r2(y0 / 7.389),
    [r2(y0 / 2.718), y0, r2(y0 * 2)]];
};
const integralLogaritmo = () => [
  `Integral definida: ∫₁² dx/x = ln 2 ≈ ?`, 0.693, [1, 0.5, 2],
];
const limiteSenoTriple = () => [
  `lim x→0 sen(3x)/x = ?`, 3, [1, 0, 9],
];
const sumaArmonica4 = () => [
  `Suma: 1 + 1/2 + 1/3 + 1/4 = ? (2 decimales)`, 25 / 12, [2, 2.5, 11 / 6],
];
const casosAmbasRojas = () => {
  const r = az(4, 12);
  return [`Bolsa con bolas rojas y azules (sin importar cuántas azules). Sacas 2 bolas sin reposición.\n¿De cuántas formas puedes sacar 2 rojas si hay ${r} rojas? (sin orden)`,
    r * (r - 1) / 2, [r * (r - 1), r, r * 2]];
};
const vennNinguno = () => {
  const soloIng = az(8, 15), soloFra = az(5, 12), ambos = az(3, 8), ninguno = az(2, 9);
  const total = soloIng + soloFra + ambos + ninguno;
  return [`En un grupo de ${total} alumnos: ${soloIng + ambos} estudian inglés, ${soloFra + ambos} francés y ${ambos} ambos idiomas.\n¿Cuántos no estudian ninguno?`,
    ninguno, [soloIng + soloFra + ambos, soloIng, ambos + ninguno]];
};
const integralXExponencial = () => [
  `Integral definida: ∫₀^1 x·eˣ dx = ?`, 1, [2.72, 0, 1.72],
];
const edoSegundoOrden = () => {
  const a = az(1, 9), b = az(1, 9), t = az(2, 4);
  return [`Ecuación: y'' = 6x, con y(0) = ${a}, y'(0) = ${b}.\nCalcula y(${t}):`, a + b * t + t ** 3,
    [a + b * t, a + 6 * t, a + b + 3 * t * t]];
};
const limiteCoeficienteLider = () => {
  const a = az(2, 12), c = az(2, 9), b = az(1, 20), d = az(1, 20);
  return [`lim x→∞ (${a}x² + ${b}x) / (${c}x² + ${d}) = ?`, a / c, [1, a * c, c / a]];
};
const parejaPokerCasos = () => {
  const r = pick([11, 12, 13]);
  const pares = r * (r - 1) / 2;
  return [`En una baraja de 52 cartas, ¿cuántas manos de 2 cartas forman pareja del mismo rango (sin importar el orden)?\nRangos en juego: ${r}`,
    pares * 6, [pares, 1326, r * 6]];
};
const volumenEsfera = () => {
  const r = az(3, 10);
  return [`Esfera de radio ${r} cm.\nVolumen (cm³, usa π = 3.14):`, r2(4 * 3.14 * r ** 3 / 3),
    [r2(4 * 3.14 * r * r), r2(3.14 * r ** 3), r2(2 * 3.14 * r)]];
};
const probabilidadGeometricaPct = () => {
  const total = pick([20, 25, 50, 100, 200]);
  const pct = az(2, 16) * 5;
  const favorable = total * pct / 100;
  return [`En un segmento de ${total} unidades, la zona favorable mide ${favorable}.\nUn punto cae igual en cualquier parte: ¿probabilidad (%) de caer en la zona favorable?`,
    pct, [100 - pct, pct / 2, total - favorable]];
};
const sumaCuadradosCubica = () => {
  const rs = new Set();
  while (rs.size < 3) rs.add(az(2, 9));
  const [r1, r2v, r3] = [...rs];
  const suma = r1 + r2v + r3, prod2 = r1 * r2v + r1 * r3 + r2v * r3;
  return [`x³ - ${suma}x² + ${prod2}x - ${r1 * r2v * r3} = 0\n¿Cuánto vale la suma de los CUADRADOS de las tres raíces?`,
    r1 * r1 + r2v * r2v + r3 * r3, [suma * suma, prod2, suma]];
};
const determinante2x2 = () => {
  const a = az(2, 9), b = az(2, 9), c = az(2, 9), d = az(2, 9);
  return [`Calcula el determinante:\n| ${a}  ${b} |\n| ${c}  ${d} |`, a * d - b * c,
    [a * d + b * c, a * d, b * c]];
};
const integralSecCuadrada = () => [
  `Integral definida: ∫₀^(π/4) sec²(x) dx = ?`, 1, [0.79, 2, 1.41],
];
const logisticaInicio = () => {
  const k = az(5, 20) * 100, a = az(3, 9);
  return [`Población: P(t) = ${k} / (1 + ${a}·e^(-t)).\nCalcula P(0):`, r2(k / (1 + a)),
    [r2(k / a), k, r2(k / 2)]];
};

// ── Repertorio ampliado: ~100 tipos por nivel ──────────────────────────
// Fábricas por familia (cada potencia/exponente es un tipo distinto de
// pregunta) + física/química/probabilidad con su trampa calculada.
const supNum = (n) => ({ 1: "", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶" })[n] ?? `^${n}`;

const integralMonomio = (n) => () => {
  const L = az(2, 4);
  const v = L ** (n + 1) / (n + 1);
  return [`Integral definida: ∫₀^${L} x${supNum(n)} dx = ?`, v, [L ** n, (n + 1) * L ** n, v + L]];
};
const derivadaMonomio = (n) => () => {
  const k = az(2, 5);
  const v = n * k ** (n - 1);
  return [`Sea f(x) = x${supNum(n)}.\nCalcula f'(${k}):`, v, [k ** n, n * k, v + k]];
};
const limitePotencia = (n) => () => {
  const a = az(2, 8);
  return [`lim x→${a} (x${supNum(n)} - ${a ** n}) / (x - ${a}) = ?`, n * a ** (n - 1),
    [a ** (n - 1), a ** n, n * a]];
};
const edoPotencia = (n) => () => {
  const c = az(1, 9), t = az(2, 4);
  return [`Ecuación diferencial: y' = x${supNum(n)}, con y(0) = ${c}.\nCalcula y(${t}):`,
    c + t ** (n + 1) / (n + 1), [c + t ** n, t ** (n + 1), c + (n + 1) * t]];
};
const sumaPotencias = (n) => () => {
  const m = az(5, 12);
  const v = n === 2 ? m * (m + 1) * (2 * m + 1) / 6 : (m * (m + 1) / 2) ** 2;
  const otra = n === 2 ? (m * (m + 1) / 2) ** 2 : m * (m + 1) * (2 * m + 1) / 6;
  return [`Suma: Σ_{k=1}^{${m}} k${supNum(n)} = ?`, v, [otra, v - m, v + m]];
};

const presionSolido = () => {
  const area = pick([2, 4, 5, 10, 20]), p = az(5, 50), f = p * area;
  return [`Fuerza de ${f} N sobre un área de ${area} m².\nPresión (Pa) = F/A:`, p, [f * area, p * 10, f + area]];
};
const trabajoMecanico = () => {
  const f = az(10, 80), d = az(3, 20);
  return [`Fuerza de ${f} N empuja un objeto ${d} m en línea recta.\nTrabajo (J) = F·d:`, f * d,
    [r2(f / d), f + d, f * d / 2]];
};
const potenciaMecanica = () => {
  const p = az(20, 300), t = az(2, 12);
  return [`Una máquina hace ${p * t} J de trabajo en ${t} s.\nSu potencia (W) = W/t:`, p,
    [p * t, p * t / 2, p + t]];
};
const energiaPotencial = () => {
  const m = az(2, 60), h = az(2, 25);
  return [`Energía potencial: Ep = m·g·h\nm = ${m} kg, g = 10, h = ${h} m. ¿Ep (J)?`, m * 10 * h,
    [m * h, m * 10, m * 10 * h / 2]];
};
const energiaElastica = () => {
  const k = az(10, 90), x = az(2, 8);
  return [`Resorte k = ${k} N/m estirado ${x} m.\nEnergía elástica (J) = ½·k·x²:`, 0.5 * k * x * x,
    [k * x * x, k * x, 0.5 * k * x]];
};
const impulsoMecanico = () => {
  const f = az(10, 90), dt = az(2, 9);
  return [`Fuerza de ${f} N aplicada durante ${dt} s.\nImpulso (N·s) = F·Δt:`, f * dt,
    [r2(f / dt), f + dt, f * dt * 2]];
};
const torqueMecanico = () => {
  const f = az(10, 80), r = az(2, 12);
  return [`Fuerza de ${f} N perpendicular a un brazo de ${r} m.\nTorque (N·m) = F·r:`, f * r,
    [r2(f / r), f + r, f * r / 2]];
};
const friccionCinetica = () => {
  const m = az(5, 40), mu = az(2, 9) / 10;
  return [`Bloque de ${m} kg (N = m·g, g = 10) con μ = ${mu}.\nFuerza de fricción (N) = μ·N:`, r2(mu * m * 10),
    [m * 10, r2(mu * m), r2(mu * m * 10 * 2)]];
};
const molaridad = () => {
  const vol = pick([0.5, 1, 2, 4]), mol = az(1, 9);
  const n = mol * vol;
  return [`Disolución con ${fmt(n)} mol de soluto en ${fmt(vol)} L.\nMolaridad (mol/L) = n/V:`, mol,
    [r2(n * vol), r2(vol / n), mol + 1]];
};
const molesQuimica = () => {
  const masaMolar = pick([18, 40, 58, 100]), n = az(1, 6);
  const masa = masaMolar * n;
  return [`Masa ${masa} g de una sustancia con masa molar ${masaMolar} g/mol.\n¿Cuántos moles hay?`, n,
    [masaMolar / n, masa - masaMolar, n * 2]];
};
const phPotencia = () => {
  const e = az(1, 6);
  return [`Disolución con [H+] = 1×10^-${e} mol/L.\nSu pH = ?`, e, [e * 2, 14 - e, e + 2]];
};
const porcentajeMasa = () => {
  const total = pick([50, 100, 200, 250]), pct = az(1, 12) * 5;
  const soluto = total * pct / 100;
  return [`Disolución de ${total} g con ${fmt(soluto)} g de soluto.\n% en masa de soluto = ?`, pct,
    [pct * 2, 100 - pct, soluto]];
};
const caudalVolumetrico = () => {
  const a = az(2, 20), v = az(3, 30);
  return [`Tubería de sección ${a} m² con flujo a ${v} m/s.\nCaudal (m³/s) = A·v:`, a * v,
    [r2(a / v), a + v, a * v / 10]];
};
const ondaVelocidad = () => {
  const lam = az(1, 9), f = az(10, 80);
  return [`Onda de longitud ${lam} m y frecuencia ${f} Hz.\nSu velocidad (m/s) = λ·f:`, lam * f,
    [r2(lam / f), lam + f, lam * f / 2]];
};
const periodoOnda = () => {
  const f = pick([100, 200, 250, 500, 1000]);
  return [`Onda de frecuencia ${f} Hz.\nSu periodo (ms) = 1000/f:`, 1000 / f,
    [f / 100, 10000 / f, 100 - f / 10]];
};
const dilatacionTermica = () => {
  const l = az(100, 500), dt = az(10, 40);
  const v = 0.000012 * l * dt;
  return [`Barra de ${l} m, α = 0.000012 /°C, ΔT = ${dt} °C.\nDilatación ΔL (m, 2 decimales) = α·L·ΔT:`, v,
    [0.000012 * l, l * dt / 1000, v * 10]];
};
const espejoFocal = () => {
  const p = pick([20, 30, 60]), q = pick([20, 30, 60]);
  return [`Espejo: 1/f = 1/p + 1/q, con p = ${p} cm y q = ${q} cm.\nDistancia focal f (cm) = ?`,
    r2(1 / (1 / p + 1 / q)), [(p + q) / 2, p * q / 10, p + q]];
};

const trabajoGasIsobarico = () => {
  const pres = pick([100, 200, 500, 800]), v1 = az(1, 5), dv = az(1, 6);
  return [`Gas a presión constante de ${pres} Pa se expande ${dv} m³.\nTrabajo (J) = P·ΔV:`, pres * dv,
    [r2(pres / dv), pres + dv, pres * dv / 10]];
};
const eficienciaCarnot = () => {
  const th = pick([400, 500, 600]), pct = az(3, 7) * 10, tc = th * (100 - pct) / 100;
  return [`Máquina de Carnot: foco caliente ${th} K, foco frío ${tc} K.\nEficiencia (%) = (1 - Tc/Th)·100:`, pct,
    [pct / 2, 100 - pct, r2(tc / th * 100)]];
};
const ratioGravitacion = () => {
  const [texto, f] = pick([
    ["la distancia entre las masas se duplica", 0.25],
    ["la distancia entre las masas se triplica", 1 / 9],
    ["la distancia entre las masas se reduce a la mitad", 4],
    ["una de las dos masas se duplica", 2],
  ]);
  return [`Ley de gravitación: si ${texto}, ¿por cuánto cambia la fuerza? (el factor)`, f, [f * 2, r2(1 / f), f + 1]];
};
const ratioCoulomb = () => {
  const [texto, f] = pick([
    ["la distancia entre las cargas se cuadruplica", 1 / 16],
    ["la distancia entre las cargas se duplica", 0.25],
    ["una de las cargas se triplica", 3],
    ["la distancia entre las cargas se reduce a la mitad", 4],
  ]);
  return [`Ley de Coulomb: si ${texto}, ¿por cuánto cambia la fuerza? (el factor)`, f, [f * 2, r2(1 / f), f + 1]];
};
const ratioIntensidad = () => {
  const [texto, f] = pick([
    ["te alejas al doble de distancia de la fuente", 0.25],
    ["te alejas al quíntuple de distancia de la fuente", 0.04],
    ["te alejas al triple de distancia de la fuente", 1 / 9],
  ]);
  return [`Intensidad de una onda: si ${texto}, ¿por cuánto cambia la intensidad? (el factor)`, f, [f * 2, r2(1 / f), f + 1]];
};
const snellSeno = () => [
  `Un rayo pasa del aire (n = 1) a un material de n = 2 con ángulo de incidencia de 30° (sen 30° = 0.5).\n¿Cuánto vale sen(θ_refractado)?`,
  0.25, [0.5, 0.75, 1],
];
const vidaMediaRestante = () => {
  const n = az(2, 5);
  return [`Una muestra radiactiva tiene vida media de 5 días.\n¿Qué porcentaje queda tras ${n * 5} días?`, 100 / 2 ** n,
    [100 / n, 50, 100 - 100 / 2 ** n]];
};
const interesContinuo = () => {
  const cap = az(1, 10) * 100;
  return [`Capital $${cap} al 100% anual con interés continuo por 1 año.\nMonto = P·e (usa e ≈ 2.718):`, r2(cap * 2.718),
    [cap * 2, cap, cap * 3.718]];
};
const anualidadFuturo = () => {
  const dep = az(1, 10) * 100;
  return [`Depositas $${dep} al final de cada año, al 10% anual, durante 3 años.\n¿Cuánto hay al final del año 3?`,
    r2(dep * 3.31), [dep * 3, r2(dep * 1.331), dep * 3.1]];
};
const detTriangular3 = () => {
  const d1 = az(2, 9), d2 = az(2, 9), d3 = az(2, 9), a = az(1, 9), b = az(1, 9), c = az(1, 9);
  return [`Determinante de la matriz triangular:\n| ${d1}  ${a}  ${b} |\n| 0  ${d2}  ${c} |\n| 0  0  ${d3} |`,
    d1 * d2 * d3, [d1 + d2 + d3, d1 * d2, d1 * d2 * d3 + a]];
};
const autovalorTriangular3 = () => {
  const set = new Set();
  while (set.size < 3) set.add(az(2, 15));
  const [menor, medio, mayor] = [...set].sort((x, y) => x - y);
  return [`Matriz triangular con diagonal ${menor}, ${medio}, ${mayor} (en ese orden).\n¿Cuál es su autovalor MAYOR?`,
    mayor, [menor, menor + medio + mayor, medio]];
};
const inversaMatriz11 = () => {
  let a, b, c, d, det;
  do { a = az(1, 9); b = az(1, 9); c = az(1, 9); d = az(1, 9); det = a * d - b * c; } while (det === 0);
  return [`Matriz [[${a}, ${b}], [${c}, ${d}]] (determinante ≠ 0).\nElemento (1,1) de su inversa (2 decimales):`,
    d / det, [r2(a / det), det, r2(1 / det)]];
};
const bayesDadoCargado = () => {
  const pAlta = 0.4 / 3;
  const pPar = 0.2 + 2 * pAlta;
  return [`Dado cargado: caras 1, 2 y 3 salen 20% cada una; las caras 4, 5 y 6 se reparten el 40% restante a partes iguales.\nSabiendo que salió par, ¿probabilidad de que haya salido el 6? (2 decimales)`,
    pAlta / pPar, [r2(pAlta), 0.5, 0.33]];
};
const hipergeometricaCasos = () => {
  const r = az(4, 9), b = az(3, 9);
  const cR2 = r * (r - 1) / 2;
  return [`Urna con ${r} bolas rojas y ${b} azules. Sacas 3 bolas sin orden.\n¿En cuántos casos salen exactamente 2 rojas y 1 azul?`,
    cR2 * b, [cR2 * (r + b), r * b, (r + b) * (r + b - 1) / 2]];
};
const esperanzaDado = () => [
  `Lanzas un dado justo y ganas tantos ¥ como marca la cara.\n¿Cuál es la ganancia ESPERADA?`, 3.5, [3, 4, 6],
];
const varianzaDado = () => [
  `Dado justo de 6 caras.\nSu VARIANZA es: (2 decimales)`, 35 / 12, [15.17, 3.5, 2.5],
];
const integralXLn = () => [
  `Integral definida: ∫₀^1 x/(x+1) dx = ?  (usa ln 2 ≈ 0.693)`, 0.307, [0.69, 0.5, 1],
];
const integralExp2x = () => [
  `Integral definida: ∫₀^1 e^(2x) dx = ?  (usa e² ≈ 7.389)`, (7.389 - 1) / 2, [7.39, 2, 3.69],
];
const edoYCuadrada = () => {
  const [y0, t] = pick([[0.5, 1], [0.25, 2], [0.5, 0.5], [0.25, 1]]);
  return [`Ecuación: y' = y², con y(0) = ${y0}.\nCalcula y(${fmt(t)}):`, y0 / (1 - y0 * t),
    [y0, r2(1 / (1 - y0 * t)), y0 + y0 * t]];
};
const integralSenoCuadrado = () => [
  `Integral definida: ∫₀^π sen²(x) dx = ?  (usa π ≈ 3.14)`, 1.57, [3.14, 0, 2],
];

const GENERADORES = {
  facil: [polEval, linealFraccion, porcentaje, leyOhm, serieGeometrica, velocidadMedia, sumaRaices, ordenOperaciones, descuentoDoble, areaTriangulo, siguienteSucesion,
    raizMayor, teoremaResto, sistema2x2, log2, energiaCinetica, sumaAritmetica, volumenPrisma, casosDados, sumaCuadradosRaices, pendienteRecta, interesCompuestoFacil, velocidadEncuentro,
    calorEspecifico, calorLatente, densidadObjeto, empujeArquimedes, presionHidraulica, gasIdealVolumen, calorCambioEstado,
    edoCuadratica, edoExponencial, bacteriasDuplican, velocidadMediaTramos, discriminanteCuadratica, areaCoronaCircular, volumenCilindro, promedioPonderadoNotas, conversionKmHs,
    integralPolinomio, derivadaEval, bernoulli, planoInclinado, combinatoria, modulo10, momento, limiteCubico, derivadaProducto, mruvDistancia,
    integralCubica, bernoulliDificil, sistema3x3, serieInfinita, caidaLibre, limiteRacional, bernoulliY0Dos, serieAlternada, integralSeno,
    integralImposible, combinatoriaGrande, integralExponencial, limiteExponencial, probMonedaCasos,
    bernoulliY0Tres, enfriamientoNewton, edoDecaimiento, integralLogaritmo, limiteSenoTriple, sumaArmonica4, casosAmbasRojas, vennNinguno,
    integralXExponencial, edoSegundoOrden, limiteCoeficienteLider, parejaPokerCasos, volumenEsfera, probabilidadGeometricaPct,
    sumaCuadradosCubica, determinante2x2, integralSecCuadrada, logisticaInicio,
    integralMonomio(1), integralMonomio(2), integralMonomio(3), derivadaMonomio(2), derivadaMonomio(3), derivadaMonomio(4),
    limitePotencia(2), limitePotencia(3), presionSolido, trabajoMecanico, potenciaMecanica, energiaPotencial, energiaElastica,
    impulsoMecanico, torqueMecanico, friccionCinetica, molaridad, molesQuimica, phPotencia, porcentajeMasa,
    caudalVolumetrico, ondaVelocidad, periodoOnda, dilatacionTermica, espejoFocal],
  dificil: [integralPolinomio, derivadaEval, bernoulli, planoInclinado, combinatoria, modulo10, momento, limiteCubico, derivadaProducto, mruvDistancia,
    integralCubica, bernoulliDificil, sistema3x3, serieInfinita, caidaLibre, limiteRacional, bernoulliY0Dos, serieAlternada, integralSeno,
    integralImposible, combinatoriaGrande, integralExponencial, limiteExponencial, probMonedaCasos,
    bernoulliY0Tres, enfriamientoNewton, edoDecaimiento, integralLogaritmo, limiteSenoTriple, sumaArmonica4, casosAmbasRojas, vennNinguno,
    integralXExponencial, edoSegundoOrden, limiteCoeficienteLider, parejaPokerCasos, volumenEsfera, probabilidadGeometricaPct,
    sumaCuadradosCubica, determinante2x2, integralSecCuadrada, logisticaInicio,
    sumaCuadradosRaices, pendienteRecta, interesCompuestoFacil, velocidadEncuentro, calorEspecifico, calorCambioEstado, gasIdealVolumen,
    discriminanteCuadratica, edoExponencial, edoCuadratica, casosDados, velocidadMediaTramos, areaCoronaCircular, volumenCilindro,
    promedioPonderadoNotas, teoremaResto, raizMayor, energiaCinetica, log2, sumaAritmetica, volumenPrisma,
    integralMonomio(1), integralMonomio(2), integralMonomio(3), integralMonomio(4), integralMonomio(5),
    derivadaMonomio(2), derivadaMonomio(3), derivadaMonomio(4), derivadaMonomio(5), derivadaMonomio(6),
    limitePotencia(2), limitePotencia(3), limitePotencia(4), edoPotencia(2), edoPotencia(3), sumaPotencias(2), sumaPotencias(3),
    trabajoGasIsobarico, eficienciaCarnot, ratioGravitacion, ratioCoulomb, ratioIntensidad, snellSeno, vidaMediaRestante,
    interesContinuo, anualidadFuturo, detTriangular3, autovalorTriangular3, inversaMatriz11, bayesDadoCargado, hipergeometricaCasos,
    esperanzaDado, varianzaDado, integralXLn, integralExp2x, edoYCuadrada, integralSenoCuadrado],
};

function generarProblema(dificultad) {
  const nivel = GENERadoresNormalizado(dificultad);
  const bolsa = GENERADORES[nivel] || GENERADORES.facil;
  for (let intento = 0; intento < 12; intento++) {
    const [texto, valor, trampas] = pick(bolsa)();
    if (Number.isFinite(valor)) {
      return { problema: texto, resultado: r2(valor), opciones: opcionesPara(valor, trampas) };
    }
  }
  return { problema: '2 + 2 = ?', resultado: 4, opciones: opcionesPara(4) };
}
function GENERadoresNormalizado(d) {
  const n = String(d || "").toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return levels.includes(n) ? n : 'facil';
}

/** Lo que escribió/tocó el usuario → valor elegido (número, letra A–D o nada). */
function valorDeRespuesta(texto, juego) {
  if (!juego) return null;
  const t = String(texto ?? "").trim().toLowerCase();
  if (!t) return null;
  if (/^[a-d]$/.test(t)) return juego.opciones["abcd".indexOf(t)] ?? null;
  const n = parseFloat(t);
  return Number.isNaN(n) ? null : fmt(n);
}

async function procesarRespuesta({ msg, sock, texto }) {
  const chatId = msg.chat;
  const juego = global.math[chatId];
  if (!juego?.juegoActivo) return false;
  const valor = valorDeRespuesta(texto, juego);
  if (valor === null) return false;
  const botId = botJid(sock);
  const chat = db.getChat(chatId);
  if (chat.primaryBot && chat.primaryBot !== botId) return false;
  const user = db.getChatUser(chatId, msg.sender);
  if (valor === juego.respuesta) {
    const [min, max] = rewardRanges[juego.dificultad] || [500, 1000];
    const coinsAleatorio = randomInt(min, max);
    db.setChatUser(chatId, msg.sender, 'coins', (user.coins || 0) + coinsAleatorio);
    clearTimeout(juego.tiempoLimite);
    delete global.math[chatId];
    await sock.reply(chatId, `「❀」Respuesta correcta. ¡Bien pensado!\n> *Ganaste ›* ¥${coinsAleatorio.toLocaleString()}`, msg);
  } else {
    juego.intentos += 1;
    if (juego.intentos >= 3) {
      clearTimeout(juego.tiempoLimite);
      delete global.math[chatId];
      await sock.reply(chatId, `「✎」Te quedaste sin intentos. La respuesta era *${juego.respuesta}*.`, msg);
    } else {
      await sock.reply(chatId, `「✎」Respuesta incorrecta, te quedan ${3 - juego.intentos} intentos.`, msg);
    }
  }
  return true;
}

export default {
  command: ['math', 'mates'],
  category: 'economy',
  description: 'Juego de matemáticas en serio: polinomios, física, Bernoulli… con botones.',
  before: async ({ msg, sock }) => {
    if (!global.math[msg.chat]?.juegoActivo) return;
    const hecho = await procesarRespuesta({ msg, sock, texto: msg.text?.trim() });
    if (hecho) return true;
  },
  run: async ({ msg, sock, args, usedPrefix, command }) => {
    const chatId = msg.chat;
    const { blocked, message: avisoEconomia, chat } = economyGate(chatId, usedPrefix);
    if (blocked) return msg.reply(avisoEconomia);
    // Tap en botón: llega como `.math <valor>` (el router convierte `math:<v>`).
    const arg0 = String(args[0] || "").replace(/^:/, "");
    if (global.math[chatId]?.juegoActivo && valorDeRespuesta(arg0, global.math[chatId]) !== null) {
      await procesarRespuesta({ msg, sock, texto: arg0 });
      return;
    }
    if (global.math[chatId]?.juegoActivo) {
      return sock.reply(chatId, 'ꕥ Ya hay un juego activo. Espera a que termine.', msg);
    }
    const dificultad = GENERadoresNormalizado(args[0]);
    if (args[0] && !levels.includes(String(args[0]).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
      return sock.reply(chatId, '「✎」Especifica una dificultad válida: *facil, dificil*', msg);
    }
    const { problema, resultado, opciones } = generarProblema(dificultad);
    const letras = 'ABCD';
    const cuerpo = `「✩」Tienes 1 minuto para resolver:\n\n> *${problema}*\n\n${opciones.map((op, i) => `${letras[i]}) ${op}`).join('\n')}\n\n_✐ Toca un botón o responde con el número o la letra. 3 intentos._`;
    let enviada = false;
    try {
      await sendInteractive(sock, chatId, {
        body: cuerpo,
        footer: '🧮 Math · a pensarle',
        buttons: opciones.map((op) => quickReply(op, `math:${op}`)),
        hoja: { titulo: problema.split('\n')[0].slice(0, 60), boton: 'Ver opciones', divisiones: [4] },
        quoted: msg,
      });
      enviada = true;
    } catch { enviada = false; }
    if (!enviada) await sock.reply(chatId, cuerpo, msg);
    global.math[chatId] = {
      juegoActivo: true, problema, respuesta: fmt(resultado), opciones,
      intentos: 0, dificultad, timeout: Date.now() + 60000,
      tiempoLimite: setTimeout(async () => {
        if (global.math[chatId]?.juegoActivo) {
          delete global.math[chatId];
          await sock.reply(chatId, `「✿」Tiempo agotado. La respuesta era *${fmt(resultado)}*.`, msg);
        }
      }, 60000),
    };
  },
};

export { generarProblema, opcionesPara, valorDeRespuesta, GENERADORES };
