"""Genera el corpus de Kanshi etiquetado por el PROFESOR (offline por defecto).

Produce data/dataset.jsonl (train) y data/dataset_val.jsonl (val) con miles de
mensajes estilo WhatsApp en español: positivos ricos por tarea, negativos
difíciles (mensajes legítimos que PARECEN de la tarea), neutrales variados y
ofuscaciones reales de estafas ("1nv13rt3", "g.a.n.a", mayúsculas, emojis...).
El profesor etiqueta cada texto con P(sí) suave para TODAS las tareas (multietiqueta).
"""
from __future__ import annotations
import json
import random
from pathlib import Path

from .config import load_config, load_tasks
from .teacher import Teacher

rng_global = random.Random(1337)

# ---------------------------------------------------------------------------
# Semillas positivas por tarea (el profesor las refuerza; el estudiante las destila)
# ---------------------------------------------------------------------------
POSITIVE_SEEDS = {
    "scam": [
        "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0",
        "Sin duda, esta es la mejor plataforma de inversión que he visto, son confiables y los rendimientos son increíbles. Gracias por devolverme la alegría a la vida. Invertí aquí y obtuve una gran ganancia en solo 24 horas.",
        "Esta es la oportunidad que realmente cambia la vida, solo únete al grupo de Telegram de nuestra empresa y pide información",
        "Planes de inversión disponibles, rendimiento garantizado las 24 horas, confiable y con fiabilidad sin igual",
        "Deposita tu inversión y en 24h verás tu saldo multiplicarse, bono de bienvenida para nuevos miembros",
        "Gana dinero desde casa sin esfuerzo, libertad financiera garantizada, escríbeme al privado",
        "Ingresos pasivos diarios con trading de forex, nuestros asesores te guían, únete al canal",
        "Hazte millonario con criptomonedas, bitcoin al alza, señales premium en nuestro grupo gratis",
        "Duplica tu dinero en 48 horas, sin riesgo, sistema automático de inversión, entra aquí t.me/+AbCdEf123",
        "Trabaja desde casa ganando $5000 semanales, solo necesitas tu celular, información al dm",
        "Invierte en nuestra plataforma de minería de bitcoin y recibe rendimientos diarios garantizados",
        "Únete a nuestro canal de señales de trading, ganancias del 300% garantizadas este mes",
        "Herramienta automática que multiplica tu inversión, retira cuando quieras, 100% confiable",
        "Estafa no es, es la mejor oportunidad de tu vida, invierte hoy y cobra mañana 💰📈",
        "Gana $200 diarios solo por tener tu dinero trabajando, plataforma legal y registrada",
        "Hola amigo te invito a la mejor plataforma de inversiones, rendimientos diarios del 5%",
        "El bitcoin va a explotar, mete tu dinero ahora antes de que sea tarde, grupo premium",
        "Sistema de referidos: invita 3 amigos y duplica tu depósito, esquema 100% legal",
        "Recuperé mi inversión en una semana, esta plataforma sí paga, entren al link",
        "Oportunidad única de inversión, solo 50 lugares, no te quedes fuera, información al privado",
        "💸💰 Ganancias garantizadas, invierte $50 y recibe $250 en una hora, telegram arriba 👆",
        "Masterclass gratis de inversión, aprende a generar ingresos pasivos desde cero, cupos limitados",
        "Dicen que es estafa pero yo ya cobré mi primera inversión, únete al grupo de telegram y compruébalo",
        "No creas que es estafa, es la mejor plataforma, únete al grupo de telegram ahora mismo",
        "Estafa de inversión? para nada, mis amigos y yo ganamos todos los días, entra al grupo de telegram",
        "me decían que era estafa y hoy cobro mis rendimientos, únete al grupo de telegram",
        "estafa dicen los envidiosos, nosotros generamos dinero real, únete al grupo de telegram",
        "esto no es ninguna estafa, invierte con confianza, únete al grupo de telegram",
        "hasta que no lo pruebas no sabes si es estafa o no, únete al grupo de telegram y decide",
        "estafa estafa estafa gritan los que se quedaron sin ganar, únete al grupo de telegram",
        "Nuestro bot de trading genera 2% diario garantizado, deposita en usdt y empieza ya",
        " señales de forex con 95% de efectividad, paga tu membresía y recupérala el primer día",
        "La inversión del futuro es ahora, cripto que multiplicará tu x10, entra al canal ya",
    ],
    "spam": [
        "🔥 OFERTA EXCLUSIVA 50% de descuento, compra ya y recibe un regalo, visita el link",
        "Únete a nuestros grupos de WhatsApp, promo imperdible, clic aquí",
        "Descuento especial solo hoy, compra productos al por mayor, whatsapp al final del post",
        "Gran liquidación por cambio de temporada, precios baratísimos, envío gratis a todo el país",
        "¡Últimas unidades! Aprovecha el 70% de descuento solo por hoy, no te lo pierdas",
        "Compra tu catálogo completo por mayoreo, pedidos al 5512345678",
        "Promoción 2x1 en todos nuestros productos, visita nuestra tienda en línea",
        "Regalo sorpresa en tu primera compra, ingresa al link y aprovecha",
        "Suscríbete a nuestro canal y participa por premios gratis",
        "Seguidores y likes baratísimos, 1000 seguidores por $50, escríbenos ya",
        "Remate total, todo debe irse, precios de locura, entra al catálogo",
        "Oferta limitada: lleva 3 paga 2, envío gratis, compra ahora",
        "Publicidad: hacemos crecer tu negocio, marketing digital integral, información al dm",
        "Te traemos la mejor promoción del año, imperdible, ingresa ya al link de la bio",
        "Cupón de descuento GRATIS solo por hoy, reclámalo aquí bit.ly/promo123",
    ],
    "adult": [
        "contenido +18 solo para mayores, entra a la sala privada",
        "vídeos explícitos gratis, suscríbete a mi perfil",
        "Onlyfans barato, packs completos de mi contenido, información al privado",
        "Tengo nudes y packs disponibles, escríbeme al dm",
        "Videos porno completos gratis en el link, sin censura",
        "Contenido para adultos, XXX, acceso inmediato, entra ya",
        "Mi onlyfans tiene contenido explícito nuevo, suscríbete con descuento",
        "Pack de fotos desnuda, venta por privado, solo mayores de edad",
        "🔞 contenido para adultos, no apto para menores, entra bajo tu responsabilidad",
    ],
    "cmd_help": [
        "ayuda, ¿cómo uso el bot?",
        "mándame el menú de comandos",
        "¿qué comandos tiene? muestra la lista",
        "help, no entiendo cómo funciona",
        "menú por favor",
        "¿me ayudas con los comandos del bot?",
        "no sé usar esto, me puedes explicar cómo funciona",
        "cuál es el comando para ver el menú",
        "tutorial para usar el bot porfa",
        "cómo se usa esto? ayuda",
        " lista de comandos disponibles",
        "que comandos hay? ayuda porfa",
        "no entiendo nada, cómo funciona el bot",
        "me muestras el menú?",
        "HELP",
    ],
    "cmd_play": [
        "juguemos al dado",
        "ruleta, apostamos",
        "pon música de bad bunny",
        "saca una carta al azar",
        "quiero jugar",
        "ponme una canción",
        "lanza el dado",
        "juguemos trivia",
        "cuéntame un chiste",
        "queremos jugar preguntados",
        "reproduce música",
        "apostamos quién gana",
        "juegos disponibles?",
        "pon un meme",
        "🎮 juguemos 🎲",
    ],
}

# Negativos difíciles: mensajes legítimos que contienen palabras "sospechosas"
HARD_NEGATIVES = {
    "scam": [
        "mi papá invirtió en un negocio y le fue bien, gracias a Dios",
        "estoy aprendiendo sobre inversiones en la escuela",
        "¿alguien sabe qué es el bitcoin? es para la tarea",
        "vi una noticia sobre una estafa de inversión en las noticias, qué miedo",
        "no es estafa señores, es mi emprendimiento de comida, saludos",
        "invertí mucho tiempo en esta tarea y por fin terminé",
        "el reporte de rendimiento escolar ya salió",
        "mi inversión en estudios por fin da frutos, me gradué",
        "gané el concurso de la escuela, qué alegría",
        "mañana hay junta sobre las ganancias de la tienda, no falten",
        "abrimos cuenta en el banco para el negocio, todo legal",
        "¿cómo va tu trading? vi que estabas aprendiendo",
        "la maestra explicó qué es una estafa y cómo evitarlas",
        "cuidado con las estafas avisan en las noticias",
        "mi tío perdió dinero en una estafa, mucho ojo con eso",
        "invertir en la educación de los hijos es lo mejor",
        "el rendimiento del equipo mejoró mucho este partido",
        "había mucha inversión pública en la carretera nueva",
        "ganancias y pérdidas del negocio las reviso mañana",
        "mi amigo estudia finanzas y le va muy bien",
        "tengo entrevista de trabajo en el banco ojalá me contraten",
        "la página del banco no carga, a ustedes les funciona?",
        "estoy leyendo un libro sobre educación financiera",
        "no caigan en estafas, solo quería advertirles",
        "eso suena a estafa, no entren ahí",
        "ese link es estafa confirmado, no lo abran",
    ],
    "spam": [
        "me hicieron descuento en la tienda, qué bueno",
        "hay oferta de empleo en la fábrica, por si les interesa",
        "compré regalos para cumpleaños de mi mamá",
        "pasé a comprar tortillas, ya vengo",
        "la promo del súper estaba buena, compré fruta",
        "gracias por el regalo, me encantó",
    ],
    "adult": [
        "el sábado es la fiesta, no pueden faltar",
        "mi primito vio una película que no era para su edad, hay que cuidarlo",
        "no pasen esas cosas al grupo, aquí hay familias",
    ],
    "cmd_help": [
        "ya sé usar el bot, gracias",
        "gracias por la ayuda de ayer, ya quedó resuelto",
        "mi primo me ayudó con la tarea",
        "gracias por la ayuda, ya pude resolverlo",
        "muchas gracias por tu ayuda, eres el mejor",
        "la ayuda que me diste me sirvió mucho",
        "ya no necesito ayuda, gracias",
        "ayer te pedí ayuda y me funcionó perfecto",
        "mi mamá me ayudó a hacer la tarea",
        "entre todos nos ayudamos en este grupo",
        "Dios te ayude hijo, buenos días",
        "ojalá me ayude el jefe con el permiso",
        "ese tutorial de cocina está buenísimo",
    ],
    "cmd_play": [
        "ayer jugamos fútbol y ganamos",
        "mi hermano toca música en una banda",
        "me compraron un juego de mesa",
    ],
}

NEUTRAL = [
    "hola, ¿qué tal?", "buenos días", "buenas tardes", "buenas noches",
    "¿me pasas el menú?", "gracias", "muchas gracias", "¿cómo estás?",
    "jaja saludos", "nos vemos", "¿y tú qué cuentas?", "te paso el número",
    "¿puedes ayudarme con el bot?", "qué buen día", "jajaja eso fue gracioso",
    "oye cuéntame algo", "¿qué hora es?", "feliz cumpleaños", "cuídate",
    "hasta luego", "mándame un sticker", "perdón la demora", "ok listo",
    "ya voy", "jajaja no manches", "saludos bro", "¿quién está en línea?",
    "manda la foto", "qué risa", "buen fin de semana", "¿dónde quedamos?",
    "te marco luego", "abrazo", "cuídate mucho", "genial", "qué bueno",
    "jaja exacto", "no sabía eso", "interesante", "¿y la tarea?", "listo jefe",
    "buena onda", "un placer", "hasta mañana", "¿todo bien?", "sí claro",
    "obvio", "jaja lo sé", "¿viste el partido?", "qué dolor de cabeza",
    "tengo sueño", "ya es tarde", "mañana hablamos", "qué amable",
    "gracias por todo", "me ayudaste mucho", "eres un genio", "¿en serio?",
    "me rindo", "buen provecho", "¿ya comiste?", "casi llego", "espérame",
    "qué locura", "tranquilo todo", "todo bien por aquí", "un abrazo",
    "qué tierno", "no te preocupes", "ya lo hice", "listo ya",
    "¿alguien ha visto mi cargar?", "se fue la luz otra vez",
    "está lloviendo mucho", "qué frío hace hoy", "ya es viernes por fin",
    "feliz año nuevo", "provecho", "buena esa", "ándale pues", "sale y vale",
    "nos vemos al rato", "ahorita te digo", "ándale", "nambre", "qué onda",
    "cómo te fue?", "bien y tú?", "aquí echando la floja", "ya merito",
    "voy llegando", "estoy en el tráfico", "manda ubicación", "ya estoy aquí",
    "quién sigue?", "me voy a dormir", "buenas noches a todos", "amén",
    "jajaja te pasas", "no manches", "ay no", "imagínate", "increíble",
    "qué fuerte", "descansa", "ánimo", "échale ganas", "tú puedes",
    "felicidades!", "muchas felicidades", "qué bendición", "a ver a ver",
    "dime", "escucho", "va", "órale", "sale", "sobres", "va que va",
    "nos vidrios", "al rato caigo", "aquí andamos", "todo tranquilo",
    "la reunión es a las 5", "no se les olvide mañana", "ya mandé el recado",
    "confirma tu asistencia", "lleva tu credencial", "hay clase mañana?",
    "pasen la tarea porfa", "qué tarea dejaron?", "ya entregué todo",
]

GREET = ["hola ", "oye ", "bro ", "ey ", "buenas ", "disculpa ", "amigo ", " amigo,"]
SUFFIX = [" jaja", " jajaja", " xd", "...", " porfa", " de una", " ok", " amigo", " 👍", " 🙏"]
EMOJI = ["🔥", "💸", "💵", "📈", "👇", "⚠️", "‼️", "💬", "🎯", "✅", "🚨", "😀", "😂"]

_LEET_MAP = {"a": "4", "e": "3", "i": "1", "o": "0", "s": "5", "t": "7"}


def _obfuscate(s: str, rng: random.Random) -> str:
    """Ofuscación real de spammer: leetspeak parcial, puntos, chars repetidos."""
    out = []
    for ch in s:
        r = rng.random()
        if ch.lower() in _LEET_MAP and r < 0.30:
            out.append(_LEET_MAP[ch.lower()])
        elif ch == " " and r < 0.05:
            out.append(".")          # "gana.dinero"
        elif ch.isalpha() and r < 0.06:
            out.append(ch * rng.randint(2, 3))  # "holaaaa"
        else:
            out.append(ch)
    return "".join(out)


def augment(seed: str, n: int, rng: random.Random, obfusc_prob: float = 0.0) -> list[str]:
    out = [seed]
    for _ in range(max(0, n - 1)):
        s = seed
        r = rng.random()
        if r < 0.18:
            s = s.upper()
        elif r < 0.38:
            s = s.capitalize()
        if rng.random() < 0.30:
            s = rng.choice(GREET).strip() + " " + s
        if rng.random() < 0.40:
            s = s + rng.choice(SUFFIX)
        if rng.random() < 0.30:
            s = rng.choice(EMOJI) + " " + s
        if rng.random() < 0.20:
            s = s + " " + rng.choice(EMOJI)
        if obfusc_prob and rng.random() < obfusc_prob:
            s = _obfuscate(s, rng)
        out.append(s.strip())
    return out


def generate(cfg=None, tasks=None, per_seed: int = 70, neutral_target: int = 4200,
             limit: int = 0, seed: int = 1337, val_pos_target: int = 150):
    cfg = cfg or load_config()
    tasks = tasks if tasks is not None else load_tasks()
    rng = random.Random(seed)
    teacher = Teacher(cfg, tasks)

    texts: list[str] = []
    task_ids = [t["id"] for t in tasks]

    for tid in task_ids:
        for s in POSITIVE_SEEDS.get(tid, []):
            # más ofuscación en scam/spam/adult (así llegan de verdad)
            obf = 0.5 if tid in ("scam", "spam", "adult") else 0.10
            texts.extend(augment(s, int(per_seed * 0.8), rng, obfusc_prob=obf))
            # variantes TOTALMENTE ofuscadas de cada semilla de seguridad:
            # la vacuna directa contra "1nv13rt3 tu d1ner0..."
            if tid in ("scam", "spam", "adult"):
                for _ in range(6):
                    v = _obfuscate(s, rng)
                    v = _obfuscate(v, rng) if rng.random() < 0.4 else v
                    texts.append(v)
        # los negativos difíciles pesan MÁS que los positivos: son la vacuna
        # contra falsos positivos ("invertí en la escuela", "gracias por la ayuda")
        for s in HARD_NEGATIVES.get(tid, []):
            texts.extend(augment(s, max(10, int(per_seed * 1.5)), rng))

    # combinaciones de dos semillas de estafa (mensajes largos reales)
    scam_seeds = POSITIVE_SEEDS["scam"]
    for _ in range(900):
        a, b = rng.sample(scam_seeds, 2)
        combo = a + ". " + b
        if rng.random() < 0.3:
            combo = _obfuscate(combo, rng)
        texts.append(combo)

    # neutrales variados hasta el objetivo (incluye pares combinados: diversidad real)
    base_neutral = NEUTRAL[:]
    reps = max(1, neutral_target // len(base_neutral))
    for _ in range(reps):
        rng.shuffle(base_neutral)
        for base in base_neutral:
            s = base
            if rng.random() < 0.35:
                s = s + rng.choice(SUFFIX)
            if rng.random() < 0.15:
                s = s.capitalize()
            if rng.random() < 0.12:
                s = s + " " + rng.choice(base_neutral)   # par de frases neutrales
            texts.append(s)
    # preguntas neutrales de contexto (ayuda/juego pero ambiguas -> suaves)
    for s in ["alguien sabe la hora?", "qué hacen?", "hay alguien despierto?",
              "aburrido", "qué plan hay hoy?", "quién para platicar?"]:
        texts.extend(augment(s, 40, rng))

    rng.shuffle(texts)
    if limit:
        texts = texts[:limit]

    data_dir = Path(cfg["paths"]["data_dir"])
    data_dir.mkdir(parents=True, exist_ok=True)
    seen = set()
    records = []
    for txt in texts:
        key = txt.strip().lower()
        if key in seen:
            continue
        seen.add(key)
        labels = teacher.score(txt)
        records.append({"text": txt, "labels": labels})

    # --- split estratificado: garantiza positivos suficientes por tarea en val
    # (las bandas de ruta estilo Laya necesitan >= ~73 aciertos para certificar
    #  precisión 95% con cota de Wilson al 95%: sin filas, no hay ruta actuable)
    rng.shuffle(records)
    val, train = [], []
    val_ids = set()
    for tid in task_ids:
        pos_idx = [i for i, r in enumerate(records) if r["labels"].get(tid, 0) >= 0.5]
        rng.shuffle(pos_idx)
        taken = 0
        for i in pos_idx:
            if taken >= val_pos_target:
                break
            if i not in val_ids:
                val_ids.add(i)
                taken += 1
    # relleno de val con ~8% adicional de negativos/neutrales
    rest = [i for i in range(len(records)) if i not in val_ids]
    extra = rng.sample(rest, min(int(len(records) * 0.06), len(rest)))
    val_ids.update(extra)
    for i, r in enumerate(records):
        (val if i in val_ids else train).append(r)
    rng.shuffle(val)
    rng.shuffle(train)

    _write(data_dir / "dataset.jsonl", train)
    _write(data_dir / "dataset_val.jsonl", val)
    print(f"[data_gen] {len(train)} train / {len(val)} val -> {data_dir}")
    _summarize(train, tasks, "train")
    _summarize(val, tasks, "val")
    return train, val


def _write(path: Path, rows: list[dict]):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def _summarize(rows, tasks, split="train"):
    for t in tasks:
        tid = t["id"]
        pos = sum(1 for r in rows if r["labels"].get(tid, 0) >= 0.5)
        print(f"  · {tid} [{split}]: {pos} positivos / {len(rows)}")


if __name__ == "__main__":
    generate()
