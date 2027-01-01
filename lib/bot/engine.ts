/**
 * Siyola bot engine — shared by the WhatsApp webhook and the dashboard
 * simulator. One entry point: processIncoming().
 *
 * Language: the bot replies in the customer's language automatically —
 * ANY language or dialect, never gated to a hardcoded list. `Lang` is a
 * free-form BCP-47-ish tag. With a Gemini (or OpenAI) key the model detects
 * and mirrors the customer's exact language+dialect for generated replies,
 * and canned flow strings are translated on demand into that language
 * (ensureCannedLanguage). Without a key, detection is script/word
 * heuristics and canned strings cover en/ar/fr/es (+ ar-MA/ar-SA dialect
 * variants) with an English fallback for other languages — an honest
 * demo-mode limit, not a product limit.
 *
 * Behaviour: booking state machine (one question at a time); catalog/cart/
 * orders; RAG answers grounded ONLY in this store's KB; image/audio/PDF
 * handling; human handoff on keywords or low confidence. All state lives in
 * conversations.state_json so it survives across isolates/requests.
 */
import { eq, and, sql } from 'drizzle-orm';
import { schema, type DB } from '../db';
import type { SiyolaEnv } from '../env';
import {
  uid, nowISO, todayISO, addDays, parseJson, parseSettings, hoursForDate,
  asciiDigits, tokenize, validLanguage, type StoreSettings,
} from '../util';
import { getAIProvider, type AIProvider } from '../ai/provider';
import { retrieve } from '../rag';
import { extractText } from '../extract';
import { notifyOwner, sendTemplate, sendText, type StoreRow } from '../whatsapp';

/** Free-form BCP-47-ish language tag, e.g. "en", "ar-MA", "es-MX", "ur", "zh-Hant". */
export type Lang = string;
export type ContactRow = typeof schema.contacts.$inferSelect;
export type ConversationRow = typeof schema.conversations.$inferSelect;

export interface BotReply { type: 'text' | 'audio' | 'interactive' | 'document'; body: string; audioBase64?: string; documentBase64?: string; fileName?: string; mimeType?: string }
export interface EngineResult {
  replies: BotReply[]; botStatus: string; confidence: number; intent: string; language: Lang;
}
export interface Incoming {
  store: StoreRow; contact: ContactRow; conversation: ConversationRow;
  type: 'text' | 'image' | 'audio' | 'pdf';
  body?: string; mediaBase64?: string; mimeType?: string; fileName?: string;
  wasAudio?: boolean; transcript?: string; whatsappMessageId?: string;
  channel?: 'whatsapp' | 'simulator';
}

interface FlowState {
  flow?: 'booking' | 'order' | null; step?: string;
  booking?: { name?: string; phone?: string; service?: string; date?: string; time?: string; notes?: string };
  cart?: { productId: string; name: string; qty: number; price: number }[];
  fulfillment?: string; address?: string;
  debounce?: { version: number; buffer: string[]; at: string };
  [k: string]: unknown;
}

// ---------------- language / dialect detection ----------------
// Heuristic fallback used when no AI key is configured (and as a hint tag
// when one is). Script ranges cover most writing systems generically;
// common-word scoring disambiguates Latin-script languages. This NEVER
// gates replies: any detected tag flows through, and with an AI key the
// model mirrors the customer's exact language/dialect regardless of tag.
const DARIJA = ['شنو', 'بغيت', 'واخا', 'دابا', 'كيفاش', 'علاش', 'بزاف', 'شوية', 'غادي', 'نهضر', 'مزيان', 'صافي', 'عافاك', 'الله يخليك', 'بشحال', 'فين', 'امتى', 'شحال', 'خاسني', 'بغينا', 'كاين', 'مكاينش', 'ديال', 'هاد', 'هادي', 'bghit', 'kifash', 'labas', 'khoya', 'wakha', 'daba', 'bzaf', 'shhal', 'safi', 'zwin', 'واش', 'نهار', 'كتسدو', 'كتعطيو', 'بغيتو', 'عندكم'];
const GULF = ['وش', 'ابي', 'أبي', 'ابغى', 'أبغى', 'الحين', 'يعطيك العافية', 'ابغا', 'وشلون', 'هلا والله', 'تكفى', 'زين', 'مره', 'مرة حلو', 'عشان', 'كذا', 'طيب', 'ابشر', 'وش تبغى', 'يبغى'];
const URDU_WORDS = ['ہے', 'ہیں', 'مجھے', 'آپ', 'چاہیے', 'کتنا', 'کب', 'کہاں', 'شکریہ', 'السلام علیکم', 'بکنگ'];
const PERSIAN_WORDS = ['می‌خواهم', 'میخوام', 'چقدر', 'سلام', 'لطفاً', 'رزرو', 'قیمت'];
// Latin-script common words per language (scored, highest wins).
const LATIN_WORDS: Record<string, string[]> = {
  en: ['hello', 'hi', 'thanks', 'thank', 'please', 'want', 'book', 'price', 'how', 'much', 'when', 'where', 'the', 'and', 'your', 'appointment'],
  es: ['hola', 'gracias', 'quiero', 'reservar', 'cita', 'precio', 'cuánto', 'cuanto', 'cuándo', 'cuando', 'dónde', 'donde', 'por', 'favor', 'mañana', 'productos', 'buenos', 'días', 'cierran', 'abren', 'sirven', 'lunes', 'té', 'cuesta', 'dura', 'tienen', 'ofrecen'],
  fr: ['bonjour', 'salut', 'merci', 'je', 'veux', 'voudrais', 'réserver', 'reserver', 'rendez-vous', 'produits', 'prix', 'combien', 'annuler', 'commander', 'horaires', 'demain', 'vous'],
  de: ['hallo', 'danke', 'ich', 'möchte', 'moechte', 'buchen', 'termin', 'preis', 'wie', 'viel', 'wann', 'wo', 'bitte', 'morgen', 'produkte', 'guten'],
  pt: ['olá', 'ola', 'obrigado', 'obrigada', 'quero', 'reservar', 'preço', 'preco', 'quanto', 'quando', 'onde', 'produtos', 'amanhã', 'amanha', 'você', 'voce', 'custa', 'demora', 'fecham', 'abrem', 'servem', 'segundas', 'chá', 'hortelã', 'vocês', 'levantar', 'marcar'],
  it: ['ciao', 'grazie', 'vorrei', 'prenotare', 'appuntamento', 'prezzo', 'quanto', 'quando', 'dove', 'prodotti', 'domani', 'per', 'favore'],
  nl: ['hallo', 'bedankt', 'ik', 'wil', 'boeken', 'afspraak', 'prijs', 'hoeveel', 'wanneer', 'waar', 'producten', 'morgen', 'alstublieft'],
  tr: ['merhaba', 'teşekkür', 'tesekkur', 'istiyorum', 'rezervasyon', 'randevu', 'fiyat', 'kaç', 'kac', 'ne', 'zaman', 'nerede', 'ürünler', 'urunler', 'yarın', 'yarin', 'lütfen', 'lutfen'],
  id: ['halo', 'terima', 'kasih', 'saya', 'ingin', 'pesan', 'harga', 'berapa', 'kapan', 'dimana', 'produk', 'besok', 'tolong', 'mau'],
  ms: ['saya', 'nak', 'tempah', 'harga', 'berapa', 'bila', 'mana', 'produk', 'esok', 'terima', 'kasih'],
  vi: ['xin', 'chào', 'chao', 'cảm', 'ơn', 'tôi', 'muốn', 'đặt', 'giá', 'bao', 'nhiêu', 'khi', 'nào', 'ở', 'đâu', 'sản', 'phẩm', 'ngày', 'mai'],
  pl: ['cześć', 'czesc', 'dziękuję', 'dziekuje', 'chcę', 'chce', 'zarezerwować', 'wizyta', 'cena', 'ile', 'kiedy', 'gdzie', 'produkty', 'jutro', 'proszę', 'prosze'],
  sv: ['hej', 'tack', 'jag', 'vill', 'boka', 'tid', 'pris', 'hur', 'mycket', 'när', 'var', 'produkter', 'imorgon'],
  da: ['hej', 'tak', 'jeg', 'vil', 'booke', 'tid', 'pris', 'hvor', 'meget', 'hvornår', 'produkter', 'morgen'],
  fi: ['hei', 'kiitos', 'haluan', 'varata', 'aika', 'hinta', 'kuinka', 'paljon', 'milloin', 'missä', 'tuotteet', 'huomenna'],
  cs: ['ahoj', 'děkuji', 'dekuji', 'chci', 'rezervovat', 'termín', 'termin', 'cena', 'kolik', 'kdy', 'kde', 'produkty', 'zítra', 'zitra'],
  ro: ['salut', 'mulțumesc', 'multumesc', 'vreau', 'rezerv', 'programare', 'preț', 'pret', 'cât', 'cat', 'când', 'cand', 'unde', 'produse', 'mâine', 'maine'],
  hu: ['szia', 'köszönöm', 'koszonom', 'szeretnék', 'foglalni', 'időpont', 'idopont', 'ár', 'mennyibe', 'mikor', 'hol', 'termékek', 'holnap'],
  sw: ['jambo', 'habari', 'asante', 'nataka', 'kuweka', 'miadi', 'bei', 'ngapi', 'lini', 'wapi', 'bidhaa', 'kesho', 'tafadhali'],
  tl: ['kamusta', 'salamat', 'gusto', 'kong', 'mag-book', 'presyo', 'magkano', 'kailan', 'saan', 'produkto', 'bukas'],
  so: ['salaam', 'mahadsanid', 'waxaan', 'rabnaa', 'ballan', 'qiimaha', 'imisa', 'goorma', 'xaggee', 'alaabta', 'berri'],
  sq: ['përshëndetje', 'pershendetje', 'faleminderit', 'dua', 'rezervoj', 'takim', 'çmimi', 'cmimi', 'sa', 'kur', 'ku', 'produkte', 'nesër', 'neser'],
  hr: ['bok', 'hvala', 'želim', 'zelim', 'rezervirati', 'termin', 'cijena', 'koliko', 'kada', 'gdje', 'proizvodi', 'sutra'],
  uz: ['salom', 'rahmat', 'men', 'xohlayman', 'bron', 'qilish', 'narx', 'qancha', 'qachon', 'qayerda', 'mahsulotlar', 'ertaga'],
  az: ['təşəkkür', 'tesekkur', 'istəyirəm', 'isteyirem', 'rezerv', 'qiymət', 'qiymet', 'nə', 'qədər', 'qeder', 'nə', 'vaxt', 'harada', 'məhsullar', 'sabah'],
};
const SCRIPT_RANGES: [RegExp, string][] = [
  [/[\u0590-\u05FF]/g, 'he'], // Hebrew
  [/[\u0370-\u03FF]/g, 'el'], // Greek
  [/[\u0530-\u058F]/g, 'hy'], // Armenian
  [/[\u10A0-\u10FF]/g, 'ka'], // Georgian
  [/[\u0900-\u097F]/g, 'hi'], // Devanagari
  [/[\u0980-\u09FF]/g, 'bn'], // Bengali
  [/[\u0A00-\u0A7F]/g, 'pa'], // Gurmukhi
  [/[\u0A80-\u0AFF]/g, 'gu'], // Gujarati
  [/[\u0B00-\u0B7F]/g, 'or'], // Odia
  [/[\u0B80-\u0BFF]/g, 'ta'], // Tamil
  [/[\u0C00-\u0C7F]/g, 'te'], // Telugu
  [/[\u0C80-\u0CFF]/g, 'kn'], // Kannada
  [/[\u0D00-\u0D7F]/g, 'ml'], // Malayalam
  [/[\u0D80-\u0DFF]/g, 'si'], // Sinhala
  [/[\u0E00-\u0E7F]/g, 'th'], // Thai
  [/[\u0E80-\u0EFF]/g, 'lo'], // Lao
  [/[\u1780-\u17FF]/g, 'km'], // Khmer
  [/[\u1000-\u109F]/g, 'my'], // Myanmar
  [/[\u1200-\u137F]/g, 'am'], // Ethiopic
  [/[\u3040-\u30FF]/g, 'ja'], // Hiragana/Katakana
  [/[\uAC00-\uD7AF]/g, 'ko'], // Hangul
  [/[\u4E00-\u9FFF]/g, 'zh'], // Han (ja/ko already handled above)
];
export function detectLanguage(text: string, fallback: Lang = 'en'): Lang {
  const fb = validLanguage(fallback, 'en');
  const t = ` ${text.toLowerCase()} `;
  if (!text.trim()) return fb;
  // Dialects first (word markers beat generic script).
  if (/^\s*(salam|salaam|assalamu alaikum|assalamualaikum)\b/.test(text.toLowerCase())) return 'ar-MA';
  if (DARIJA.some((w) => t.includes(w))) return 'ar-MA';
  if (GULF.some((w) => t.includes(w))) return 'ar-SA';
  if (URDU_WORDS.some((w) => t.includes(w))) return 'ur';
  // Urdu-specific letters (ے ھ ڑ ٹ ڈ) — must win over Persian, since
  // پ/چ/گ are ordinary Urdu letters too.
  if (/[ےھڑٹڈ]/.test(text)) return 'ur';
  if (PERSIAN_WORDS.some((w) => t.includes(w))) {
    if (/[\u0600-\u06FF]/.test(text)) return 'fa';
  }
  // Dominant non-Latin script.
  let bestScript: string | null = null; let bestCount = 0;
  for (const [re, lang] of SCRIPT_RANGES) {
    const n = (text.match(re) ?? []).length;
    if (n > bestCount) { bestCount = n; bestScript = lang; }
  }
  const arabic = (text.match(/[\u0600-\u06FF\u0750-\u077F]/g) ?? []).length;
  const cyrillic = (text.match(/[\u0400-\u04FF]/g) ?? []).length;
  const latin = (text.match(/[a-zA-ZÀ-ÖØ-öø-ÿĀ-ž]/g) ?? []).length;
  const dominant = Math.max(bestCount, arabic, cyrillic, latin);
  if (bestScript && bestCount >= 2 && bestCount === dominant) return bestScript;
  if (arabic >= 2 && arabic === dominant) return fb.startsWith('ar') ? fb : 'ar';
  if (cyrillic >= 2 && cyrillic === dominant) {
    if (/[іїєґІЇЄҐ]/.test(text)) return 'uk';
    if (/[ЃЌЅЏѓќѕџ]/.test(text)) return 'mk';
    if (/[ЂЋЖЉЊЋЏђћљњџ]/.test(text)) return 'sr';
    return fb === 'ru' || fb === 'uk' || fb === 'bg' ? fb : 'ru';
  }
  // Latin script: common-word scoring across many languages.
  if (latin >= 2) {
    const words = new Set(t.split(/[^\p{L}\p{N}'-]+/u).filter(Boolean));
    let bestLang: string | null = null; let bestScore = 0;
    for (const [lang, vocab] of Object.entries(LATIN_WORDS)) {
      const score = vocab.reduce((n, w) => n + (words.has(w) || t.includes(` ${w} `) ? 1 : 0), 0);
      if (score > bestScore) { bestScore = score; bestLang = lang; }
    }
    if (bestLang && bestScore >= 1) {
      // A single weak hit shouldn't override a known contact language.
      if (bestScore === 1 && fb !== 'en' && bestLang === 'en') return fb;
      return bestLang;
    }
    return fb;
  }
  return fb;
}
/** Base language subtag: "ar-MA" -> "ar", "zh-Hant" -> "zh". */
export const baseLang = (lang: Lang): string => lang.toLowerCase().split('-')[0];

// ---------------- localized strings (never mix languages) ----------------
// Canned flow strings ship for en/ar/fr/es (+ ar-MA/ar-SA dialect variants).
// Any other language: translated on demand by the AI provider when a key is
// configured (ensureCannedLanguage below); English fallback in demo mode.
type Dict = Record<string, string>;
const L: Record<string, Dict> = {
  en: {
    handoff: 'Okay, I will connect you with the store team. Someone will reply here shortly. 🙏',
    checkStore: 'I will check with the store and get back to you shortly.',
    options: 'I can help you: 1) Book an appointment 2) Show products 3) Answer questions. What would you like?',
    askName: 'Great, let\'s book! What is your name?',
    askPhone: 'Thanks {name}. Is {phone} the best phone number for the booking? Reply yes, or send another number.',
    askService: 'Which service would you like?\n{list}\nReply with the number or the name.',
    askDate: 'What date? Send YYYY-MM-DD (for example {example}), or say "tomorrow".',
    askTime: 'What time? We are open {open}–{close}. Send HH:MM, for example 10:30.',
    askNotes: 'Any notes for us? (allergies, preferences…) Reply "no" if none.',
    summary: 'Please confirm your booking:\n• Name: {name}\n• Phone: {phone}\n• Service: {service}\n• Date: {date}\n• Time: {time}\n• Notes: {notes}\nReply YES to confirm or NO to cancel.',
    confirmed: '✅ Booking received! {service} on {date} at {time}. We will confirm shortly. Thank you, {name}!',
    cancelled: 'No problem, I cancelled that. Anything else I can help with?',
    nothingToCancel: 'I could not find an active booking or order to cancel. Anything else I can help with?',
    changed: 'Okay, let\'s change that.',
    slotTaken: 'Sorry, {time} on {date} is already booked for {service}. Available alternatives: {alts}. Which time works?',
    closedDay: 'Sorry, we are closed on {date}. Please pick another date (YYYY-MM-DD).',
    outsideHours: 'We are open {open}–{close}. Please pick a time in that range (HH:MM).',
    badDate: 'I didn\'t understand that date. Please send YYYY-MM-DD, or say "tomorrow".',
    badTime: 'I didn\'t understand that time. Please send HH:MM, for example 14:00.',
    badService: 'Please reply with the number or name of a service:\n{list}',
    products: 'Here are our products:\n{list}\nReply with a number/name to add it to your cart, or "checkout" when done.',
    added: 'Added {name} ×{qty} ({price} {currency}). Cart total: {total} {currency}. Add more, or reply "checkout".',
    cartEmpty: 'Your cart is empty. Reply "show products" to see the catalog.',
    askQty: 'How many × {name}?',
    askFulfillment: 'Delivery or pickup? Reply "delivery" or "pickup".',
    askAddress: 'What is the delivery address?',
    orderSummary: 'Please confirm your order:\n{items}\nTotal: {total} {currency}\n{fulfillment}\nReply YES to place the order or NO to cancel.',
    orderConfirmed: '✅ Order placed! Total {total} {currency}. We will contact you to confirm. Thank you!',
    heard: 'I heard your voice note: "{transcript}"',
    receipt: 'Thank you, I received your receipt. I\'ve shared it with the store team to verify. 🧾',
    damaged: 'I\'m sorry about that! I opened a support ticket and the store team will help you with the damaged item.',
    imageProduct: 'This looks like: {desc}. {match}',
    imageOther: 'Thanks for the photo! {desc} How can I help you with it?',
    docSummary: 'Thanks, I read your document. Here is the key content:\n{text}',
    outOfStock: 'Sorry, {name} is out of stock right now.',
    priceOf: '{name} is {price} {currency}. {stock}',
    inStock: 'In stock ({stock} available).', noStock: 'Currently out of stock.',
    deliveryTo: 'Delivery to: {address}', pickupLine: 'Pickup from store',
  },
  es: {
    handoff: 'De acuerdo, te conecto con el equipo de la tienda. Alguien te responderá aquí en breve. 🙏',
    checkStore: 'Voy a consultarlo con la tienda y te respondo en breve.',
    options: 'Puedo ayudarte a: 1) Reservar una cita 2) Ver productos 3) Responder preguntas. ¿Qué prefieres?',
    askName: '¡Perfecto, reservemos! ¿Cuál es tu nombre?',
    askPhone: 'Gracias {name}. ¿El número {phone} es el mejor para la reserva? Responde sí, o envía otro número.',
    askService: '¿Qué servicio quieres?\n{list}\nResponde con el número o el nombre.',
    askDate: '¿Qué fecha? Envía AAAA-MM-DD (por ejemplo {example}), o di "mañana".',
    askTime: '¿A qué hora? Abrimos {open}–{close}. Envía HH:MM, por ejemplo 10:30.',
    askNotes: '¿Alguna nota para nosotros? (alergias, preferencias…) Responde "no" si ninguna.',
    summary: 'Confirma tu reserva:\n• Nombre: {name}\n• Teléfono: {phone}\n• Servicio: {service}\n• Fecha: {date}\n• Hora: {time}\n• Notas: {notes}\nResponde SÍ para confirmar o NO para cancelar.',
    confirmed: '✅ ¡Reserva recibida! {service} el {date} a las {time}. Confirmaremos en breve. ¡Gracias, {name}!',
    cancelled: 'Sin problema, lo cancelé. ¿Algo más en lo que pueda ayudarte?',
    nothingToCancel: 'No encontré una reserva o pedido activo para cancelar. ¿Algo más en lo que pueda ayudarte?',
    changed: 'De acuerdo, lo cambiamos.',
    slotTaken: 'Lo siento, las {time} del {date} ya están reservadas para {service}. Alternativas: {alts}. ¿Qué hora te viene bien?',
    closedDay: 'Lo siento, cerramos el {date}. Elige otra fecha (AAAA-MM-DD).',
    outsideHours: 'Abrimos {open}–{close}. Elige una hora en ese horario (HH:MM).',
    badDate: 'No entendí esa fecha. Envía AAAA-MM-DD, o di "mañana".',
    badTime: 'No entendí esa hora. Envía HH:MM, por ejemplo 14:00.',
    badService: 'Responde con el número o el nombre de un servicio:\n{list}',
    products: 'Estos son nuestros productos:\n{list}\nResponde con un número/nombre para añadirlo al carrito, o "pedir" cuando termines.',
    added: 'Añadido {name} ×{qty} ({price} {currency}). Total del carrito: {total} {currency}. Añade más, o responde "pedir".',
    cartEmpty: 'Tu carrito está vacío. Responde "productos" para ver el catálogo.',
    askQty: '¿Cuántos × {name}?',
    askFulfillment: '¿Entrega a domicilio o recogida? Responde "entrega" o "recogida".',
    askAddress: '¿Cuál es la dirección de entrega?',
    orderSummary: 'Confirma tu pedido:\n{items}\nTotal: {total} {currency}\n{fulfillment}\nResponde SÍ para pedir o NO para cancelar.',
    orderConfirmed: '✅ ¡Pedido realizado! Total {total} {currency}. Te contactaremos para confirmar. ¡Gracias!',
    heard: 'Escuché tu nota de voz: "{transcript}"',
    receipt: 'Gracias, recibí tu recibo. Lo compartí con el equipo de la tienda para verificarlo. 🧾',
    damaged: '¡Lo siento! Abrí un ticket de soporte y el equipo de la tienda te ayudará con el artículo dañado.',
    imageProduct: 'Esto parece: {desc}. {match}',
    imageOther: '¡Gracias por la foto! {desc} ¿En qué puedo ayudarte?',
    docSummary: 'Gracias, leí tu documento. Esto es lo esencial:\n{text}',
    outOfStock: 'Lo siento, {name} está agotado ahora mismo.',
    priceOf: '{name} cuesta {price} {currency}. {stock}',
    inStock: 'En stock ({stock} disponibles).', noStock: 'Actualmente agotado.',
    deliveryTo: 'Entrega a: {address}', pickupLine: 'Recogida en tienda',
  },
  fr: {
    handoff: 'D\'accord, je vous connecte avec l\'équipe du magasin. Quelqu\'un vous répondra ici très vite. 🙏',
    checkStore: 'Je vérifie avec le magasin et je reviens vers vous très vite.',
    options: 'Je peux vous aider : 1) Réserver un rendez-vous 2) Voir les produits 3) Répondre à vos questions. Que souhaitez-vous ?',
    askName: 'Parfait, réservons ! Quel est votre nom ?',
    askPhone: 'Merci {name}. Le numéro {phone} est-il le bon pour la réservation ? Répondez oui, ou envoyez un autre numéro.',
    askService: 'Quel service souhaitez-vous ?\n{list}\nRépondez avec le numéro ou le nom.',
    askDate: 'Quelle date ? Envoyez AAAA-MM-JJ (par exemple {example}), ou dites « demain ».',
    askTime: 'À quelle heure ? Nous sommes ouverts {open}–{close}. Envoyez HH:MM, par exemple 10:30.',
    askNotes: 'Des remarques ? (allergies, préférences…) Répondez « non » si aucune.',
    summary: 'Veuillez confirmer votre réservation :\n• Nom : {name}\n• Téléphone : {phone}\n• Service : {service}\n• Date : {date}\n• Heure : {time}\n• Remarques : {notes}\nRépondez OUI pour confirmer ou NON pour annuler.',
    confirmed: '✅ Réservation reçue ! {service} le {date} à {time}. Nous confirmerons bientôt. Merci {name} !',
    cancelled: 'Pas de souci, j\'ai annulé. Autre chose ?',
    changed: 'D\'accord, modifions cela.',
    slotTaken: 'Désolé, {time} le {date} est déjà réservé pour {service}. Alternatives : {alts}. Quelle heure vous convient ?',
    closedDay: 'Désolé, nous sommes fermés le {date}. Choisissez une autre date (AAAA-MM-JJ).',
    outsideHours: 'Nous sommes ouverts {open}–{close}. Choisissez une heure dans cette plage (HH:MM).',
    badDate: 'Je n\'ai pas compris cette date. Envoyez AAAA-MM-JJ, ou dites « demain ».',
    badTime: 'Je n\'ai pas compris cette heure. Envoyez HH:MM, par exemple 14:00.',
    badService: 'Répondez avec le numéro ou le nom du service :\n{list}',
    products: 'Voici nos produits :\n{list}\nRépondez avec un numéro/nom pour l\'ajouter au panier, ou « commander » pour terminer.',
    added: 'Ajouté {name} ×{qty} ({price} {currency}). Total du panier : {total} {currency}. Ajoutez-en d\'autres, ou répondez « commander ».',
    cartEmpty: 'Votre panier est vide. Répondez « produits » pour voir le catalogue.',
    askQty: 'Combien de × {name} ?',
    askFulfillment: 'Livraison ou retrait ? Répondez « livraison » ou « retrait ».',
    askAddress: 'Quelle est l\'adresse de livraison ?',
    orderSummary: 'Veuillez confirmer votre commande :\n{items}\nTotal : {total} {currency}\n{fulfillment}\nRépondez OUI pour commander ou NON pour annuler.',
    orderConfirmed: '✅ Commande passée ! Total {total} {currency}. Nous vous contacterons pour confirmer. Merci !',
    heard: 'J\'ai écouté votre message vocal : « {transcript} »',
    receipt: 'Merci, j\'ai reçu votre reçu. Je l\'ai transmis à l\'équipe du magasin pour vérification. 🧾',
    damaged: 'Désolé ! J\'ai ouvert un ticket d\'assistance, l\'équipe du magasin va vous aider.',
    imageProduct: 'Cela ressemble à : {desc}. {match}',
    imageOther: 'Merci pour la photo ! {desc} Comment puis-je vous aider ?',
    docSummary: 'Merci, j\'ai lu votre document. Voici l\'essentiel :\n{text}',
    outOfStock: 'Désolé, {name} est en rupture de stock.',
    priceOf: '{name} coûte {price} {currency}. {stock}',
    inStock: 'En stock ({stock} disponibles).', noStock: 'Actuellement en rupture de stock.',
    deliveryTo: 'Livraison : {address}', pickupLine: 'Retrait au magasin',
  },
  ar: {
    handoff: 'حسناً، سأصلك بفريق المتجر. سيرد عليك أحد هنا قريباً. 🙏',
    checkStore: 'سأتحقق مع المتجر وأعود إليك قريباً.',
    options: 'يمكنني مساعدتك في: 1) حجز موعد 2) عرض المنتجات 3) الإجابة عن أسئلتك. ماذا تريد؟',
    askName: 'ممتاز، لنحجز! ما اسمك؟',
    askPhone: 'شكراً {name}. هل رقم {phone} هو الرقم المناسب للحجز؟ أجب بنعم أو أرسل رقماً آخر.',
    askService: 'ما الخدمة التي تريدها؟\n{list}\nأجب بالرقم أو الاسم.',
    askDate: 'ما التاريخ؟ أرسل YYYY-MM-DD (مثال {example}) أو قل "غداً".',
    askTime: 'ما الوقت؟ نعمل من {open} إلى {close}. أرسل HH:MM، مثال 10:30.',
    askNotes: 'هل لديك ملاحظات؟ (حساسية، تفضيلات…) أجب "لا" إن لم توجد.',
    summary: 'يرجى تأكيد الحجز:\n• الاسم: {name}\n• الهاتف: {phone}\n• الخدمة: {service}\n• التاريخ: {date}\n• الوقت: {time}\n• ملاحظات: {notes}\nأجب بنعم للتأكيد أو لا للإلغاء.',
    confirmed: '✅ تم استلام حجزك! {service} بتاريخ {date} الساعة {time}. سنؤكد قريباً. شكراً {name}!',
    cancelled: 'لا مشكلة، ألغيت ذلك. هل تحتاج شيئاً آخر؟',
    changed: 'حسناً، لنغيّر ذلك.',
    slotTaken: 'عذراً، الساعة {time} بتاريخ {date} محجوزة لخدمة {service}. بدائل متاحة: {alts}. أي وقت يناسبك؟',
    closedDay: 'عذراً، نحن مغلقون بتاريخ {date}. اختر تاريخاً آخر (YYYY-MM-DD).',
    outsideHours: 'نعمل من {open} إلى {close}. اختر وقتاً ضمن هذا النطاق (HH:MM).',
    badDate: 'لم أفهم التاريخ. أرسل YYYY-MM-DD أو قل "غداً".',
    badTime: 'لم أفهم الوقت. أرسل HH:MM، مثال 14:00.',
    badService: 'أجب برقم الخدمة أو اسمها:\n{list}',
    products: 'هذه منتجاتنا:\n{list}\nأجب برقم أو اسم لإضافته إلى السلة، أو "اطلب" عند الانتهاء.',
    added: 'تمت إضافة {name} ×{qty} ({price} {currency}). مجموع السلة: {total} {currency}. أضف المزيد أو أجب "اطلب".',
    cartEmpty: 'سلتك فارغة. أجب "المنتجات" لعرض الكتالوج.',
    askQty: 'كم قطعة من {name}؟',
    askFulfillment: 'توصيل أم استلام من المتجر؟ أجب "توصيل" أو "استلام".',
    askAddress: 'ما عنوان التوصيل؟',
    orderSummary: 'يرجى تأكيد الطلب:\n{items}\nالمجموع: {total} {currency}\n{fulfillment}\nأجب بنعم لتأكيد الطلب أو لا للإلغاء.',
    orderConfirmed: '✅ تم استلام طلبك! المجموع {total} {currency}. سنتواصل معك للتأكيد. شكراً!',
    heard: 'سمعت رسالتك الصوتية: "{transcript}"',
    receipt: 'شكراً، استلمت الإيصال وشاركته مع فريق المتجر للتحقق. 🧾',
    damaged: 'أعتذر عن ذلك! فتحت تذكرة دعم وسيساعدك فريق المتجر بخصوص المنتج التالف.',
    imageProduct: 'يبدو أن هذا: {desc}. {match}',
    imageOther: 'شكراً على الصورة! {desc} كيف يمكنني مساعدتك؟',
    docSummary: 'شكراً، قرأت مستندك. إليك أهم ما فيه:\n{text}',
    outOfStock: 'عذراً، {name} غير متوفر حالياً.',
    priceOf: 'سعر {name} هو {price} {currency}. {stock}',
    inStock: 'متوفر ({stock} قطعة).', noStock: 'غير متوفر حالياً.',
    deliveryTo: 'التوصيل إلى: {address}', pickupLine: 'الاستلام من المتجر',
  },
  'ar-SA': {} as Dict, 'ar-MA': {} as Dict,
};
// Dialect variants override key phrases; the rest falls back to generic ar.
L['ar-SA'] = {
  ...L.ar,
  handoff: 'تمام، أحوّلك على فريق المتجر الحين، وبيردون عليك هنا قريب. 🙏',
  checkStore: 'أتحقق لك من المتجر وأرجع لك قريب.',
  options: 'أقدر أساعدك في: 1) حجز موعد 2) عرض المنتجات 3) الإجابة عن أسئلتك. وش تبغى؟',
  askName: 'تمام، خلنا نحجز! وش اسمك؟',
  askService: 'وش الخدمة اللي تبغاها؟\n{list}\nرد بالرقم أو الاسم.',
  askDate: 'وش التاريخ؟ أرسل YYYY-MM-DD (مثال {example}) أو قل "بكرة".',
  askTime: 'وش الوقت؟ دوامنا {open}–{close}. أرسل HH:MM، مثال 10:30.',
  confirmed: '✅ وصلنا حجزك! {service} بتاريخ {date} الساعة {time}. نأكد لك قريب، يعطيك العافية {name}!',
  cancelled: 'ولا يهمك، ألغيتها. تحتاج شي ثاني؟',
  heard: 'سمعت رسالتك الصوتية: "{transcript}"',
  products: 'هذي منتجاتنا:\n{list}\nرد برقم أو اسم عشان أضيفه للسلة، أو "اطلب" إذا خلصت.',
};
L['ar-MA'] = {
  ...L.ar,
  handoff: 'واخا، غادي نوصلك مع فريق المحل دابا، وغادي يجاوبوك هنا قريب. 🙏',
  checkStore: 'غادي نسول المحل ونرجع ليك قريب.',
  options: 'نقدر نعاونك في: 1) تحجز موعد 2) تشوف المنتجات 3) نجاوب على الأسئلة ديالك. شنو بغيتي؟',
  askName: 'مزيان، يالاه نحجزو! شنو سميتك؟',
  askPhone: 'شكراً {name}. واش رقم {phone} هو الرقم المناسب للحجز؟ جاوب بنعم ولا صيفط رقم آخر.',
  askService: 'شنو الخدمة اللي بغيتي؟\n{list}\nجاوب بالرقم ولا بالاسم.',
  askDate: 'شنو التاريخ؟ صيفط YYYY-MM-DD (مثال {example}) ولا قول "غدا".',
  askTime: 'شنو الوقت؟ خدامين من {open} حتى {close}. صيفط HH:MM، مثال 10:30.',
  askNotes: 'عندك شي ملاحظات؟ (حساسية، تفضيلات…) جاوب "لا" إلا ما كاين والو.',
  summary: 'أكد ليا الحجز عافاك:\n• الاسم: {name}\n• الهاتف: {phone}\n• الخدمة: {service}\n• التاريخ: {date}\n• الوقت: {time}\n• ملاحظات: {notes}\nجاوب بنعم للتأكيد ولا لا للإلغاء.',
  confirmed: '✅ وصلنا الحجز ديالك! {service} نهار {date} مع {time}. غادي نأكدو قريب. شكراً {name}!',
  cancelled: 'ماشي مشكل، لغيتها. خاصك شي حاجة أخرى؟',
  changed: 'واخا، نبدلوها.',
  slotTaken: 'سمح ليا، {time} نهار {date} محجوزة لخدمة {service}. بدائل خاوية: {alts}. شنو الوقت اللي يناسبك؟',
  closedDay: 'سمح ليا، سادين نهار {date}. اختار تاريخ آخر (YYYY-MM-DD).',
  badDate: 'ما فهمتش التاريخ. صيفط YYYY-MM-DD ولا قول "غدا".',
  badTime: 'ما فهمتش الوقت. صيفط HH:MM، مثال 14:00.',
  products: 'هادو المنتجات ديالنا:\n{list}\nجاوب برقم ولا اسم باش نزيدو للسلة، ولا "اطلب" ملي تسالي.',
  added: 'تزاد {name} ×{qty} ({price} {currency}). مجموع السلة: {total} {currency}. زيد آخرين ولا جاوب "اطلب".',
  cartEmpty: 'السلة ديالك خاوية. جاوب "المنتجات" باش تشوف الكتالوج.',
  askFulfillment: 'توصيل ولا تجي تاخدو من المحل؟ جاوب "توصيل" ولا "استلام".',
  askAddress: 'شنو عنوان التوصيل؟',
  orderConfirmed: '✅ وصلنا الطلب ديالك! المجموع {total} {currency}. غادي نتواصلو معاك للتأكيد. شكراً!',
  heard: 'سمعت الرسالة الصوتية ديالك: "{transcript}"',
  damaged: 'سمح ليا على هادشي! حليت تذكرة دعم وفريق المحل غادي يعاونك على المنتج المتضرر.',
};
const t = (lang: Lang, key: string, vars: Record<string, string | number> = {}) => {
  let s = L[lang]?.[key] ?? L[baseLang(lang)]?.[key] ?? L.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

/**
 * With an AI key, translate the canned flow strings into the customer's
 * language on first use (cached per isolate), so booking/order steps work
 * in ANY language — not just the shipped en/ar/fr/es. Placeholders like
 * {name} must survive translation; entries that lose one are dropped and
 * fall back to English for that string. No key / failure = English fallback.
 */
const cannedCache = new Map<string, Promise<void>>();
async function ensureCannedLanguage(ai: AIProvider, lang: Lang): Promise<void> {
  const base = baseLang(lang);
  if (L[lang] || L[base] || ai.name === 'demo') return;
  let pending = cannedCache.get(lang);
  if (!pending) {
    pending = (async () => {
      try {
        const res = await ai.generateText(
          `Translate every value in this JSON object into the language with BCP-47 tag "${lang}", ` +
          'in the natural everyday dialect a shop assistant would use with a customer. ' +
          'Keep every {placeholder} exactly as-is, keep emojis, line breaks (\\n) and numbers. ' +
          'Reply with ONLY the translated JSON object, same keys.\n' + JSON.stringify(L.en),
          { raw: true, maxTokens: 4096 },
        );
        if (!res.ok || !res.text) { cannedCache.delete(lang); return; }
        const parsed = JSON.parse(res.text.replace(/```json|```/g, '').trim()) as Record<string, unknown>;
        const dict: Dict = {};
        for (const [key, enValue] of Object.entries(L.en)) {
          const v = parsed[key];
          if (typeof v !== 'string' || !v.trim()) continue;
          const placeholders = enValue.match(/\{\w+\}/g) ?? [];
          if (placeholders.every((ph) => v.includes(ph))) dict[key] = v;
        }
        if (Object.keys(dict).length >= 10) L[lang] = dict; else cannedCache.delete(lang);
      } catch (e) { cannedCache.delete(lang); console.error('[bot] canned translation failed for', lang, e); }
    })();
    cannedCache.set(lang, pending);
  }
  await pending;
}

// ---------------- intent helpers ----------------
// Multilingual keyword sets (examples across many languages — they help
// the deterministic flow, they do not limit which languages are supported;
// generated replies mirror the customer via the AI provider).
const has = (text: string, words: string[]) => {
  const s = text.toLowerCase();
  return words.some((w) => {
    const needle = w.toLowerCase();
    // Latin-script words need word boundaries ("hi" must not match "this",
    // "book" must not match "facebook"); other scripts match as substrings
    // because prefixes/suffixes attach to the stem.
    if (/^[a-z0-9' -]+$/.test(needle)) {
      const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'u').test(s);
    }
    return s.includes(needle);
  });
};
const HANDOFF = ['human', 'manager', 'call me', 'i want a person', 'real person', 'agent', 'customer service',
  'موظف', 'مدير', 'اتصل بي', 'إنسان', 'شخص حقيقي', 'بغيت نهضر مع شي واحد', 'نهضر مع شي واحد', 'كلمني', 'اتصلوا بي',
  'humain', 'responsable', 'une personne', 'hablar con una persona', 'hablar con alguien', 'agente', 'persona real',
  'mensch', 'mitarbeiter', 'echte person', 'falar com uma pessoa', 'atendente', 'humano',
  'yetkili', 'müşteri temsilcisi', 'insanla', 'انسانی نمائندہ', 'منیجر', 'کسی انسان سے', 'इंसान से', 'अधिकारी से',
  'bicara dengan manusia', 'admin', 'orang asli', 'parlare con una persona', 'operatore',
  'mens', 'medewerker', 'człowiek', 'konsultant', 'mtu halisi', 'nhân viên', 'người thật'];
const CANCEL = ['cancel', 'إلغاء', 'الغاء', 'ألغي', 'الغي', 'annuler', 'annule', 'بلاش', 'صافي بلاش', 'ما بغيتش',
  'cancelar', 'cancela', 'stornieren', 'abbrechen', 'iptal', 'منسوخ', 'रद्द', 'batalkan', 'batal',
  'annulla', 'annuleren', 'anuluj', 'ghairi', 'hủy', 'huỷ', 'afuta', 'vazgeç'];
const CHANGE = ['change', 'بدّل', 'بدل', 'غيّر', 'غير الموعد', 'changer', 'modifier', 'رجوع', 'back', 'retour',
  'cambiar', 'ändern', 'aendern', 'mudar', 'alterar', 'değiştir', 'degistir', 'تبدیل', 'बदलो', 'ubah', 'ganti',
  'cambiare', 'wijzigen', 'zmień', 'zmien', 'badili', 'đổi', 'geri'];
const BOOK = ['book', 'booking', 'appointment', 'reserve', 'reservation', 'حجز', 'أحجز', 'احجز', 'موعد', 'réserver', 'reserver', 'rendez-vous', 'نحجز', 'بغيت نحجز',
  'reservar', 'reserva', 'cita', 'buchen', 'termin', 'reservieren', 'agendar', 'marcar consulta',
  'rezervasyon', 'randevu', 'بکنگ', 'ملاقات', 'बुकिंग', 'अपॉइंटमेंट', 'pesan janji', 'buat janji', 'reservasi',
  'prenotare', 'prenotazione', 'appuntamento', 'boeken', 'afspraak', 'zarezerwować', 'wizyta', 'rezerwacja',
  'kuweka miadi', 'miadi', 'đặt lịch', 'lịch hẹn', 'mag-book', 'réservation'];
const CATALOG = ['show products', 'products', 'catalog', 'catalogue', 'المنتجات', 'منتجات', 'الكتالوج', 'produits', 'montre produits', 'شنو عندكم', 'وش عندكم', 'عرض المنتجات',
  'productos', 'catálogo', 'catalogo', 'produkte', 'katalog', 'produtos', 'ürünler', 'urunler', 'katalog',
  'مصنوعات', 'प्रोडक्ट', 'उत्पाद', 'produk', 'prodotti', 'producten', 'produkty', 'bidhaa', 'sản phẩm', 'menu'];
const CHECKOUT = ['checkout', 'place order', 'order now', 'اطلب', 'أطلب', 'اطلب الآن', 'commander', 'تأكيد الطلب', 'خلصت', 'صافي طلب',
  'pedir', 'hacer pedido', 'confirmar pedido', 'bestellen', 'encomendar', 'fazer pedido', 'sipariş ver', 'siparis ver',
  'آرڈر کریں', 'ऑर्डर करें', 'pesan sekarang', 'checkout', 'ordinare', 'bestellen', 'zamów', 'zamow', 'agiza', 'đặt hàng'];
const YES = ['yes', 'yeah', 'yep', 'confirm', 'ok', 'okay', 'نعم', 'ايه', 'أيوه', 'تمام', 'واخا', 'صافي', 'oui', "d'accord", 'أكد', 'اكد',
  'sí', 'si', 'vale', 'claro', 'ja', 'genau', 'sim', 'evet', 'tamam', 'ہاں', 'جی ہاں', 'हाँ', 'हां', 'iya', 'ya',
  'sì', 'certo', 'ja', 'tak', 'ndiyo', 'vâng', 'oo', 'évet', 'ano', 'da'];
const NO = ['no', 'nope', 'لا', 'لأ', 'non', 'ما بغيتش', 'nein', 'não', 'nao', 'hayır', 'hayir',
  'نہیں', 'नहीं', 'tidak', 'nggak', 'no', 'nee', 'nie', 'hapana', 'không', 'hindi', 'nem', 'ne'];
const GREET = ['hi', 'hello', 'hey', 'salam', 'salaam', 'assalamu alaikum', 'assalamualaikum', 'السلام', 'مرحبا', 'أهلا', 'اهلا', 'سلام', 'bonjour', 'salut', 'هلا',
  'hola', 'buenos días', 'buenas', 'hallo', 'guten tag', 'olá', 'ola', 'merhaba', 'selam',
  'السلام علیکم', 'नमस्ते', 'halo', 'ciao', 'hoi', 'cześć', 'czesc', 'jambo', 'habari', 'xin chào', 'kamusta', 'hej'];
const PRICE_WORDS = ['price', 'how much', 'cost', 'سعر', 'بشحال', 'شحال', 'كم سعر', 'بكم', 'prix', 'combien',
  'precio', 'cuánto cuesta', 'cuanto cuesta', 'cuánto', 'preis', 'wie viel', 'preço', 'preco', 'quanto custa', 'quanto',
  'fiyat', 'kaç para', 'kac para', 'قیمت', 'کتنا', 'कीमत', 'कितना', 'harga', 'berapa', 'prezzo', 'quanto costa',
  'prijs', 'hoeveel', 'cena', 'ile kosztuje', 'bei gani', 'giá', 'bao nhiêu', 'magkano'];
const isYes = (s: string) => YES.some((w) => s.trim().toLowerCase() === w || s.trim().toLowerCase().startsWith(w + ' ') || s.trim().toLowerCase().startsWith(w + ','));
const isNo = (s: string) => NO.some((w) => s.trim().toLowerCase() === w || s.trim().toLowerCase().startsWith(w + ' ') || s.trim().toLowerCase().startsWith(w + ','));

const TOMORROW = ['tomorrow', 'غداً', 'غدا', 'بكرة', 'demain', 'mañana', 'manana', 'morgen', 'amanhã', 'amanha', 'yarın', 'yarin', 'کل', 'कल', 'besok', 'domani', 'jutro', 'kesho', 'ngày mai', 'bukas', 'holnap', 'zítra', 'zitra', 'mâine', 'maine'];
const TODAY = ['today', 'اليوم', "aujourd'hui", 'aujourdhui', 'دابا اليوم', 'hoy', 'heute', 'hoje', 'bugün', 'bugun', 'آج', 'आज', 'hari ini', 'oggi', 'vandaag', 'dzisiaj', 'dzis', 'leo', 'hôm nay', 'ngayon'];
const DAY_AFTER = ['after tomorrow', 'بعد غد', 'بعد بكرة', 'après-demain', 'pasado mañana', 'übermorgen', 'depois de amanhã', 'öbür gün', 'پرسوں', 'परसों', 'lusa', 'dopodomani', 'pojutrze', 'kesho kutwa'];
function parseDate(text: string): string | null {
  const s = asciiDigits(text.toLowerCase());
  const valid = (y: string, m: string, d: string) => {
    const dt = new Date(Date.UTC(+y, +m - 1, +d));
    return dt.getUTCFullYear() === +y && dt.getUTCMonth() === +m - 1 && dt.getUTCDate() === +d
      ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : null;
  };
  const iso = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return valid(iso[1], iso[2], iso[3]);
  const dmy = s.match(/(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?/);
  if (dmy) {
    const year = dmy[3] ? (dmy[3].length === 2 ? '20' + dmy[3] : dmy[3]) : String(new Date().getUTCFullYear());
    return valid(year, dmy[2], dmy[1]);
  }
  if (has(s, DAY_AFTER)) return addDays(todayISO(), 2);
  if (has(s, TOMORROW)) return addDays(todayISO(), 1);
  if (has(s, TODAY)) return todayISO();
  return null;
}
function parseTime(text: string): string | null {
  const s = asciiDigits(text.toLowerCase());
  const m = s.match(/(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|صباحاً|صباحا|مساءً|مساء|الصباح|العشية|العصر|de la mañana|de la tarde|morgens|abends|da manhã|da tarde|sabah|akşam|aksam)?/);
  if (!m || (!/[:h.]/.test(s) && !m[3] && !/الساعة|ساعة|مع|at|à|a las|um|às|saat|بجے|बजे|jam|alle|om|o godzinie/.test(s))) return null;
  let h = parseInt(m[1], 10); const min = parseInt(m[2] ?? '0', 10);
  const marker = m[3] ?? '';
  if ((marker.startsWith('pm') || marker.startsWith('p.m') || /مساء|العشية|العصر|tarde|abends|akşam|aksam/.test(marker) || /शाम|شام/.test(s)) && h < 12) h += 12;
  if ((marker.startsWith('am') || marker.startsWith('a.m')) && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fromMinutes = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

// ---------------- main entry ----------------
export async function processIncoming(db: DB, env: SiyolaEnv, input: Incoming): Promise<EngineResult> {
  const now = nowISO();
  // Re-read fresh rows (state may have changed since the caller loaded them).
  const store = (await db.select().from(schema.stores).where(eq(schema.stores.id, input.store.id)).limit(1))[0] ?? input.store;
  const contact = (await db.select().from(schema.contacts).where(eq(schema.contacts.id, input.contact.id)).limit(1))[0] ?? input.contact;
  const conversation = (await db.select().from(schema.conversations).where(eq(schema.conversations.id, input.conversation.id)).limit(1))[0] ?? input.conversation;
  const settings: StoreSettings = parseSettings(store.settingsJson);
  const state: FlowState = parseJson<FlowState>(conversation.stateJson, {});
  const rawText = (input.wasAudio && input.transcript ? input.transcript : input.body ?? '').trim();
  const fallbackLang = validLanguage(contact.language, validLanguage(store.language, 'en'));
  const language = detectLanguage(rawText || input.transcript || '', fallbackLang);

  // Persist inbound + contact/conversation bookkeeping (always, even bot-off).
  await db.insert(schema.messages).values({
    id: uid(), storeId: store.id, conversationId: conversation.id, contactId: contact.id,
    direction: 'in', senderType: 'customer', type: input.type,
    body: input.wasAudio ? (input.transcript ?? rawText) : rawText,
    whatsappMessageId: input.whatsappMessageId ?? '', status: 'received', createdAt: now,
  });
  await db.update(schema.contacts).set({
    // Only learn language from actual text (media with no caption must not
    // overwrite a known customer language with the fallback).
    ...(rawText ? { language } : {}),
    firstMessage: contact.firstMessage || rawText.slice(0, 500),
  }).where(eq(schema.contacts.id, contact.id));
  await db.update(schema.conversations).set({
    lastCustomerMessageAt: now, lastMessageAt: now, unread: (conversation.unread ?? 0) + 1,
  }).where(eq(schema.conversations.id, conversation.id));

  const finish = async (replies: BotReply[], botStatus: string, confidence: number, intent: string): Promise<EngineResult> => {
    for (const r of replies) {
      await db.insert(schema.messages).values({
        id: uid(), storeId: store.id, conversationId: conversation.id, contactId: contact.id,
        direction: 'out', senderType: 'bot', type: r.type === 'interactive' ? 'interactive' : r.type,
        body: r.body, status: 'sent', createdAt: nowISO(),
      });
    }
    state.language = language; state.lastIntent = intent;
    await db.update(schema.conversations).set({
      botStatus, stateJson: JSON.stringify(state), lastMessageAt: nowISO(),
    }).where(eq(schema.conversations.id, conversation.id));
    // Usage counting lives in lib/whatsapp.ts (every real/demo send), so
    // simulator replies don't inflate WhatsApp usage counters.
    return { replies, botStatus, confidence, intent, language };
  };
  const say = (body: string): BotReply[] => [{ type: 'text', body }];
  const createHandoff = async (reason: string) => {
    // Smart human routing: multiple agents, availability + round-robin.
    const settings = parseSettings(store.settingsJson);
    const agents = (Array.isArray(settings.humanAgents) ? settings.humanAgents : [])
      .filter((a: any) => a && a.phone) as { name?: string; phone: string; available?: boolean; from?: string; to?: string }[];
    let chosen: typeof agents[number] | undefined;
    if (agents.length) {
      const nowT = new Date().toLocaleTimeString('en-GB', { hour12: false, timeZone: store.timezone || 'UTC' }).slice(0, 5);
      const available = agents.filter((a) => a.available !== false && (!a.from || !a.to || (a.from <= a.to ? nowT >= a.from && nowT <= a.to : nowT >= a.from || nowT <= a.to)));
      const pool = available.length ? available : agents;
      const last = typeof settings.lastHandoffIndex === 'number' ? settings.lastHandoffIndex : -1;
      chosen = pool[(last + 1) % pool.length];
      settings.lastHandoffIndex = (last + 1) % pool.length;
      await db.update(schema.stores).set({ settingsJson: JSON.stringify(settings) }).where(eq(schema.stores.id, store.id)).catch(() => {});
    }
    await db.insert(schema.handoffTasks).values({
      id: uid(), storeId: store.id, conversationId: conversation.id, contactId: contact.id,
      reason: chosen ? `${reason} -> ${chosen.name || chosen.phone}` : reason, status: 'pending', createdAt: nowISO(),
    });
    const alert = `Handoff needed (${reason})\n${contact.name || contact.phone}: "${rawText.slice(0, 200)}"`;
    if (chosen) await sendText(db, env, store, chosen.phone, `🔔 ${alert}`, { skipWindowCheck: true }).catch(() => {});
    else await notifyOwner(db, env, store, `Handoff needed (${reason})`, `${contact.name || contact.phone}: "${rawText.slice(0, 200)}"`);
  };

  // Bot OFF, or a human owns this conversation → stay silent.
  if (!store.botOn || conversation.botStatus === 'human' || conversation.botStatus === 'handoff_pending') {
    return finish([], conversation.botStatus, 1, 'bot_off_or_human');
  }

  const ai = await getAIProvider(env);
  // Any-language canned flow strings when an AI key is configured.
  if (!GREET.includes(rawText.trim().toLowerCase().replace(/[!.,؟?]+$/, ''))) await ensureCannedLanguage(ai, language);
  const voicePrefix: BotReply[] = input.wasAudio && input.transcript
    ? say(t(language, 'heard', { transcript: input.transcript })) : [];
  const withVoice = async (replies: BotReply[], status: string, conf: number, intent: string) => {
    // Voice reply: only when the store enabled it AND TTS is available.
    if (input.wasAudio && store.voiceReply && replies[0]?.type === 'text') {
      const tts = await ai.synthesizeSpeech(replies[0].body).catch(() => ({ ok: false } as const));
      if (tts.ok && tts.audioBase64) {
        return finish([{ type: 'audio', body: replies[0].body, audioBase64: tts.audioBase64, mimeType: tts.mimeType }, ...replies.slice(1)], status, conf, intent);
      }
    }
    return finish([...voicePrefix, ...replies], status, conf, intent);
  };

  // ---------- media ----------
  if (input.type === 'image' && input.mediaBase64) {
    const hint = `${input.fileName ?? ''} ${input.body ?? ''}`.toLowerCase();
    let cls = await ai.classifyImage(input.mediaBase64, input.mimeType ?? 'image/jpeg')
      .catch(() => ({ ok: false, category: 'other' as const, description: '' }));
    if (ai.name === 'demo') { // keyword hints in demo mode
      if (/receipt|invoice|فاتورة|إيصال|ايصال|reçu|facture|recibo|quittung|fatura|رسید|रसीद|kwitansi/.test(hint)) cls = { ...cls, category: 'receipt' };
      else if (/damag|broken|leak|تالف|مكسور|متضرر|endommag|dañado|danado|beschädigt|quebrado|hasarlı|خراب|टूटा|rusak/.test(hint)) cls = { ...cls, category: 'damaged' };
      else if (/product|منتج|produit|producto|produkt|produto|ürün|مصنوعات|उत्पाद|produk/.test(hint)) cls = { ...cls, category: 'product' };
    }
    if (cls.category === 'receipt') {
      await db.insert(schema.supportTickets).values({
        id: uid(), storeId: store.id, contactId: contact.id, conversationId: conversation.id,
        subject: 'Receipt verification', description: cls.ocrText || cls.description || 'Customer sent a receipt photo.',
        status: 'open', createdAt: nowISO(),
      });
      await notifyOwner(db, env, store, 'Receipt received', `${contact.phone} sent a receipt for verification.`);
      return withVoice(say(t(language, 'receipt')), 'bot', 0.9, 'image_receipt');
    }
    if (cls.category === 'damaged') {
      await db.insert(schema.supportTickets).values({
        id: uid(), storeId: store.id, contactId: contact.id, conversationId: conversation.id,
        subject: 'Damaged item', description: cls.description || 'Customer reported a damaged item (photo).',
        status: 'open', createdAt: nowISO(),
      });
      await notifyOwner(db, env, store, 'Damaged item reported', `${contact.phone}: ${cls.description}`);
      return withVoice(say(t(language, 'damaged')), 'bot', 0.9, 'image_damaged');
    }
    if (cls.category === 'product') {
      const products = await activeProducts(db, store.id);
      const match = bestProductMatch(products, `${cls.description} ${input.body ?? ''}`);
      const matchText = match
        ? t(language, 'priceOf', { name: match.name, price: match.price, currency: match.currency, stock: match.stock > 0 ? t(language, 'inStock', { stock: match.stock }) : t(language, 'noStock') })
        : t(language, 'checkStore');
      return withVoice(say(t(language, 'imageProduct', { desc: cls.description || '—', match: matchText })), 'bot', 0.8, 'image_product');
    }
    return withVoice(say(t(language, 'imageOther', { desc: cls.description })), 'bot', 0.6, 'image_other');
  }
  if (input.type === 'pdf') {
    let text = input.body ?? '';
    if (!text && input.mediaBase64) {
      const ex = await extractText({ base64: input.mediaBase64, mimeType: input.mimeType ?? 'application/pdf', fileName: input.fileName, env });
      text = ex.text;
    }
    if (!text.trim()) {
      await createHandoff('media_problem');
      return withVoice(say(t(language, 'checkStore')), 'handoff_pending', 0.2, 'pdf_unreadable');
    }
    const summary = ai.name !== 'demo'
      ? (await ai.generateText(`Summarize this customer document in 3 short bullet points, replying in the customer's language (detected tag: ${language}; mirror their exact language/dialect). Document:\n${text.slice(0, 6000)}`)).text
      : text.replace(/\s+/g, ' ').slice(0, 500);
    return withVoice(say(t(language, 'docSummary', { text: summary || text.slice(0, 500) })), 'bot', 0.85, 'pdf');
  }

  const text = rawText;
  const lower = text.toLowerCase();
  if (!text) return withVoice(say(t(language, 'options')), 'bot', 0.5, 'empty');

  // ---------- handoff keywords (any time) ----------
  if (has(lower, HANDOFF)) {
    state.flow = null; state.step = undefined; state.booking = {}; state.cart = []; state.address = ''; state.fulfillment = undefined;
    await createHandoff('keyword');
    return withVoice(say(t(language, 'handoff')), 'handoff_pending', 1, 'handoff');
  }
  // ---------- cancel / change inside a flow ----------
  if (state.flow && has(lower, CANCEL)) {
    state.flow = null; state.step = undefined; state.booking = {}; state.cart = [];
    return withVoice(say(t(language, 'cancelled')), 'bot', 1, 'cancel');
  }
  if (state.flow === 'booking' && has(lower, CHANGE)) {
    const steps = ['name', 'phone', 'service', 'date', 'time', 'notes', 'confirm'];
    const idx = Math.max(0, steps.indexOf(state.step ?? 'name') - 1);
    state.step = steps[idx];
    return withVoice(say(`${t(language, 'changed')}\n${bookingQuestion(language, settings, state, contact)}`), 'bot', 1, 'change');
  }

  // ---------- cancel with no active flow (e.g. "cancel my booking") ----------
  // Must run before booking intent: "cancel my booking" contains "booking"
  // and previously STARTED a new booking instead of cancelling.
  if (!state.flow && has(lower, CANCEL)) {
    const myBookings = await db.select().from(schema.bookings)
      .where(and(eq(schema.bookings.storeId, store.id), eq(schema.bookings.contactId, contact.id)));
    const active = myBookings.filter((b) => b.status === 'pending' || b.status === 'confirmed')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (active) {
      await db.update(schema.bookings).set({ status: 'cancelled' }).where(eq(schema.bookings.id, active.id));
      return withVoice(say(`${t(language, 'cancelled')} (${active.service}, ${active.date} ${active.time})`), 'bot', 1, 'booking_cancelled_by_chat');
    }
    const myOrders = await db.select().from(schema.orders)
      .where(and(eq(schema.orders.storeId, store.id), eq(schema.orders.contactId, contact.id)));
    const openOrder = myOrders.filter((o) => o.status === 'new')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (openOrder) {
      await db.update(schema.orders).set({ status: 'cancelled' }).where(eq(schema.orders.id, openOrder.id));
      for (const item of parseJson<{ productId: string; qty: number }[]>(openOrder.itemsJson, [])) {
        await db.update(schema.products)
          .set({ stock: sql`${schema.products.stock} + ${item.qty}` })
          .where(and(eq(schema.products.id, item.productId), eq(schema.products.storeId, store.id)));
      }
      return withVoice(say(t(language, 'cancelled')), 'bot', 1, 'order_cancelled_by_chat');
    }
    return withVoice(say(t(language, 'nothingToCancel')), 'bot', 0.9, 'cancel_nothing');
  }

  // ---------- booking flow ----------
  // A question ABOUT booking ("what is the booking code?", "how much is a
  // booking?") is not a booking request — let it reach the KB instead.
  const questionAboutBooking = !state.flow && has(lower, BOOK) &&
    (has(lower, PRICE_WORDS) || /^(what|how|when|where|why|which|who|is|are|do|does|can|qué|que|cómo|como|cuándo|cuando|combien|quel|quelle|شنو|كم|متى|क्या|کیا)/i.test(text.trim())) &&
    !has(lower, ['i want to book', 'want to book', 'book an appointment', 'book a', 'make a booking', 'بغيت نحجز', 'quiero reservar', 'je veux réserver', 'quero marcar', 'quero reservar']);
  if (state.flow === 'booking' || (!state.flow && has(lower, BOOK) && !questionAboutBooking)) {
    if (!state.flow) { state.flow = 'booking'; state.step = 'name'; state.booking = {}; 
      return withVoice(say(t(language, 'askName')), 'bot', 1, 'booking_start'); }
    const b = (state.booking ??= {});
    switch (state.step) {
      case 'name':
        b.name = text.slice(0, 80); state.step = 'phone';
        return withVoice(say(t(language, 'askPhone', { name: b.name, phone: contact.phone })), 'bot', 1, 'booking');
      case 'phone': {
        const digits = asciiDigits(text).replace(/[^\d+]/g, '');
        if (!isYes(text) && digits.length < 7) {
          return withVoice(say(t(language, 'askPhone', { name: b.name ?? '', phone: contact.phone })), 'bot', 0.7, 'booking');
        }
        b.phone = isYes(text) ? contact.phone : digits;
        state.step = 'service';
        return withVoice(say(t(language, 'askService', { list: serviceList(settings) })), 'bot', 1, 'booking');
      }
      case 'service': {
        const svc = pickFromList(settings.bookingServices, text);
        if (!svc) return withVoice(say(t(language, 'badService', { list: serviceList(settings) })), 'bot', 0.7, 'booking');
        b.service = svc; state.step = 'date';
        return withVoice(say(t(language, 'askDate', { example: addDays(todayISO(), 1) })), 'bot', 1, 'booking');
      }
      case 'date': {
        const date = parseDate(text);
        if (!date || date < todayISO()) return withVoice(say(t(language, 'badDate')), 'bot', 0.7, 'booking');
        const hours = hoursForDate(settings, date);
        if (!hours) return withVoice(say(t(language, 'closedDay', { date })), 'bot', 0.9, 'booking');
        b.date = date; state.step = 'time';
        return withVoice(say(t(language, 'askTime', hours)), 'bot', 1, 'booking');
      }
      case 'time': {
        const time = parseTime(text) ?? (asciiDigits(text).match(/^(\d{1,2}):(\d{2})$/) ? asciiDigits(text).padStart(5, '0') : null);
        if (!time) return withVoice(say(t(language, 'badTime')), 'bot', 0.7, 'booking');
        const hours = hoursForDate(settings, b.date!)!;
        if (toMinutes(time) < toMinutes(hours.open) || toMinutes(time) >= toMinutes(hours.close)) {
          return withVoice(say(t(language, 'outsideHours', hours)), 'bot', 0.9, 'booking');
        }
        if (await slotTaken(db, store.id, b.date!, time, b.service!)) {
          const alts = await alternativeSlots(db, store.id, b.date!, time, b.service!, hours);
          return withVoice(say(t(language, 'slotTaken', { time, date: b.date!, service: b.service!, alts: alts.join(', ') || '—' })), 'bot', 0.95, 'booking_slot_taken');
        }
        b.time = time; state.step = 'notes';
        return withVoice(say(t(language, 'askNotes')), 'bot', 1, 'booking');
      }
      case 'notes':
        b.notes = isNo(text) || has(lower, ['none', 'لا شيء', 'ما كاين', 'aucune', 'ninguna', 'ninguno', 'keine', 'nenhuma', 'yok', 'کوئی نہیں', 'कोई नहीं', 'tidak ada']) ? '' : text.slice(0, 500);
        state.step = 'confirm';
        return withVoice(say(t(language, 'summary', {
          name: b.name!, phone: b.phone!, service: b.service!, date: b.date!, time: b.time!, notes: b.notes || '—',
        })), 'bot', 1, 'booking');
      case 'confirm': {
        if (isNo(text) || has(lower, CANCEL)) {
          state.flow = null; state.step = undefined; state.booking = {};
          return withVoice(say(t(language, 'cancelled')), 'bot', 1, 'booking_cancelled');
        }
        if (!isYes(text)) {
          return withVoice(say(t(language, 'summary', {
            name: b.name!, phone: b.phone!, service: b.service!, date: b.date!, time: b.time!, notes: b.notes || '—',
          })), 'bot', 0.7, 'booking');
        }
        // Final double-booking re-check right before insert.
        if (await slotTaken(db, store.id, b.date!, b.time!, b.service!)) {
          const hours = hoursForDate(settings, b.date!)!;
          const alts = await alternativeSlots(db, store.id, b.date!, b.time!, b.service!, hours);
          state.step = 'time';
          return withVoice(say(t(language, 'slotTaken', { time: b.time!, date: b.date!, service: b.service!, alts: alts.join(', ') || '—' })), 'bot', 0.95, 'booking_slot_taken');
        }
        try {
          await db.insert(schema.bookings).values({
            id: uid(), storeId: store.id, contactId: contact.id, conversationId: conversation.id,
            service: b.service!, date: b.date!, time: b.time!, customerName: b.name!, phone: b.phone!,
            status: 'pending', notes: b.notes ?? '', createdAt: nowISO(),
          });
        } catch {
          // Lost a race for the slot (partial unique index) — offer alternatives.
          const hours = hoursForDate(settings, b.date!)!;
          const alts = await alternativeSlots(db, store.id, b.date!, b.time!, b.service!, hours);
          state.step = 'time';
          return withVoice(say(t(language, 'slotTaken', { time: b.time!, date: b.date!, service: b.service!, alts: alts.join(', ') || '—' })), 'bot', 0.95, 'booking_slot_taken');
        }
        if (!contact.name || contact.name === 'Simulator Customer') await db.update(schema.contacts).set({ name: b.name }).where(eq(schema.contacts.id, contact.id));
        await notifyOwner(db, env, store, 'New booking',
          `${b.name} (${b.phone}) — ${b.service}, ${b.date} ${b.time}. Notes: ${b.notes || '—'}`);
        // Confirmation template attempt (approved-only; demo-logged without keys).
        // The in-window text reply below is the customer-facing confirmation.
        await sendTemplate(db, env, store, contact.phone, 'booking_confirmation',
          [b.name!, b.service!, b.date!, b.time!], baseLang(language)).catch(() => null);
        const done = { ...b };
        state.flow = null; state.step = undefined; state.booking = {};
        return withVoice(say(t(language, 'confirmed', { service: done.service!, date: done.date!, time: done.time!, name: done.name! })), 'bot', 1, 'booking_confirmed');
      }
      default:
        state.flow = 'booking'; state.step = 'name';
        return withVoice(say(t(language, 'askName')), 'bot', 0.8, 'booking');
    }
  }

  // ---------- catalog / orders ----------
  const products = await activeProducts(db, store.id);
  if (has(lower, CATALOG) || (state.flow === 'order' && state.step === 'browse' && has(lower, ['more', 'المزيد', 'زيد', 'más', 'mas', 'plus', 'mehr', 'mais', 'daha', 'اور', 'और', 'lagi']))) {
    state.flow = 'order'; state.step = 'browse'; state.cart ??= [];
    const list = products.map((p, i) =>
      `${i + 1}. ${p.name} — ${p.price} ${p.currency}${p.stock > 0 ? ` (${p.stock})` : ' ✕'}`).join('\n');
    // Interactive-list payload is used on the WhatsApp path via
    // sendInteractiveList; the text list is the universal fallback.
    return withVoice([{ type: 'interactive', body: t(language, 'products', { list }) }], 'bot', 1, 'catalog');
  }
  const addMatch = lower.match(/^(?:add|أضف|اضف|زيد|ajoute|ajouter|añade|anade|agrega|hinzufügen|hinzufugen|adiciona|adicionar|ekle|شامل کریں|जोड़ें|जोडें|tambah|aggiungi|toevoegen|dodaj|ongeza)\s+(.+)$/);
  if (state.flow === 'order' || addMatch) {
    state.flow = 'order'; state.cart ??= [];
    if (has(lower, CHECKOUT) && state.step !== 'fulfillment' && state.step !== 'address' && state.step !== 'confirm') {
      if (!state.cart.length) return withVoice(say(t(language, 'cartEmpty')), 'bot', 0.9, 'order');
      state.step = 'fulfillment';
      return withVoice(say(t(language, 'askFulfillment')), 'bot', 1, 'order');
    }
    if (state.step === 'fulfillment') {
      const pickupWords = ['pickup', 'pick up', 'استلام', 'retrait', 'نجي ناخدو', 'من المحل', 'recogida', 'recoger', 'abholung', 'abholen', 'retirada', 'retirar', 'teslim al', 'gel al', 'خود آؤں گا', 'ले जाऊंगा', 'ambil sendiri', 'ritiro', 'ophalen', 'odbiór', 'odbior'];
      const deliveryWords = ['delivery', 'deliver', 'توصيل', 'livraison', 'entrega', 'entregar', 'lieferung', 'liefern', 'entrega', 'teslimat', 'kargo', 'ڈیلیوری', 'डिलीवरी', 'antar', 'pengiriman', 'consegna', 'bezorging', 'dostawa', 'uwasilishaji'];
      if (!has(lower, pickupWords) && !has(lower, deliveryWords)) {
        return withVoice(say(t(language, 'askFulfillment')), 'bot', 0.7, 'order');
      }
      state.fulfillment = has(lower, pickupWords) ? 'pickup' : 'delivery';
      if (state.fulfillment === 'delivery') { state.step = 'address'; return withVoice(say(t(language, 'askAddress')), 'bot', 1, 'order'); }
      state.step = 'confirm';
      return withVoice(say(orderSummary(language, state, store.currency)), 'bot', 1, 'order');
    }
    if (state.step === 'address') {
      state.address = text.slice(0, 300); state.step = 'confirm';
      return withVoice(say(orderSummary(language, state, store.currency)), 'bot', 1, 'order');
    }
    if (state.step === 'confirm') {
      if (isNo(text)) { state.flow = null; state.step = undefined; state.cart = [];
        return withVoice(say(t(language, 'cancelled')), 'bot', 1, 'order_cancelled'); }
      if (!isYes(text)) return withVoice(say(orderSummary(language, state, store.currency)), 'bot', 0.7, 'order');
      // Re-check stock at confirm (it may have sold out while chatting).
      const fresh = await activeProducts(db, store.id);
      const soldOut = state.cart.find((i) => (fresh.find((p) => p.id === i.productId)?.stock ?? 0) < i.qty);
      if (soldOut) {
        return withVoice(say(t(language, 'outOfStock', { name: soldOut.name })), 'bot', 0.95, 'order_out_of_stock');
      }
      const total = state.cart.reduce((s, i) => s + i.qty * i.price, 0);
      await db.insert(schema.orders).values({
        id: uid(), storeId: store.id, contactId: contact.id, conversationId: conversation.id,
        itemsJson: JSON.stringify(state.cart), total, currency: store.currency,
        fulfillment: state.fulfillment ?? 'delivery', address: state.address ?? '',
        status: 'new', notes: '', createdAt: nowISO(),
      });
      for (const item of state.cart) {
        await db.update(schema.products)
          .set({ stock: sql`max(0, ${schema.products.stock} - ${item.qty})` })
          .where(and(eq(schema.products.id, item.productId), eq(schema.products.storeId, store.id)));
      }
      await notifyOwner(db, env, store, 'New order',
        `${contact.name || contact.phone}: ${state.cart.map((i) => `${i.name} ×${i.qty}`).join(', ')} — ${total} ${store.currency} (${state.fulfillment})`);
      state.flow = null; state.step = undefined; state.cart = []; state.address = '';
      return withVoice(say(t(language, 'orderConfirmed', { total, currency: store.currency })), 'bot', 1, 'order_confirmed');
    }
    // browse step: number / name / "add X [qty]"
    const rawTarget = addMatch ? addMatch[1] : text;
    const qtyMatch = asciiDigits(rawTarget.toLowerCase()).match(/(?:x|×)\s*(\d+)\s*$/) ??
      (addMatch ? asciiDigits(rawTarget.toLowerCase()).match(/\s(\d+)\s*$/) : null);
    const target = qtyMatch ? rawTarget.slice(0, rawTarget.length - qtyMatch[0].length).trim() : rawTarget;
    const product = pickProduct(products, target || rawTarget);
    if (product) {
      if (product.stock <= 0) return withVoice(say(t(language, 'outOfStock', { name: product.name })), 'bot', 0.95, 'order');
      const qty = Math.min(product.stock, Math.max(1, qtyMatch ? parseInt(qtyMatch[1], 10) : 1));
      const existing = state.cart.find((i) => i.productId === product.id);
      if (existing) existing.qty = Math.min(product.stock, existing.qty + qty);
      else state.cart.push({ productId: product.id, name: product.name, qty, price: product.price });
      const total = state.cart.reduce((s, i) => s + i.qty * i.price, 0);
      return withVoice(say(t(language, 'added', {
        name: product.name, qty, price: product.price, currency: store.currency, total,
      })), 'bot', 1, 'order_add');
    }
    if (state.step === 'browse' && !has(lower, GREET)) {
      // fall through to KB below; keep order flow open
    }
  }

  // ---------- pre-made media replies (voice / PDF uploaded in Teach) ----------
  if (input.type === 'text' && rawText) {
    const media = await db.select().from(schema.mediaReplies).where(eq(schema.mediaReplies.storeId, store.id)).catch(() => []);
    const lower = rawText.toLowerCase();
    const hit = media.find((m) => m.trigger.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).some((k) => lower.includes(k)));
    if (hit) {
      return finish([hit.kind === 'audio'
        ? { type: 'audio', body: hit.fileName || 'Voice message', audioBase64: hit.base64, mimeType: hit.mimeType || 'audio/ogg' }
        : { type: 'document', body: hit.fileName || 'Document', documentBase64: hit.base64, fileName: hit.fileName || 'file.pdf', mimeType: hit.mimeType || 'application/pdf' }],
        'bot', 1, 'media_reply');
    }
  }

  // ---------- greeting ----------
  if (has(lower, GREET) && text.length < 40 && !state.flow) {
    const welcome = settings.welcome && baseLang(language) === baseLang(validLanguage(store.language, 'en')) ? settings.welcome : '';
    return withVoice(say(`${welcome ? welcome + '\n' : ''}${t(language, 'options')}`), 'bot', 0.95, 'greeting');
  }

  // ---------- product price question ----------
  const mentionsService = settings.bookingServices.some((svc) => lower.includes(svc.toLowerCase()));
  const priceProduct = has(lower, PRICE_WORDS) && !mentionsService
    ? bestProductMatch(products, text, true) : null;
  if (priceProduct) {
    return withVoice(say(t(language, 'priceOf', {
      name: priceProduct.name, price: priceProduct.price, currency: priceProduct.currency,
      stock: priceProduct.stock > 0 ? t(language, 'inStock', { stock: priceProduct.stock }) : t(language, 'noStock'),
    })), 'bot', 0.95, 'product_price');
  }

  // ---------- RAG KB answer (this store only, grounded) ----------
  const chunks = await retrieve(db, store.id, text, 4, ai);
  const top = chunks[0];
  const threshold = Math.max(0.3, typeof settings.handoffThreshold === 'number' ? settings.handoffThreshold : 0.35);
  // Confidence IS the retrieval score now (embedding cosine or keyword
  // overlap). The old 0.3+0.65*score formula let any weak match answer.
  const confidence = top ? top.score : 0;
  if (!top || confidence < threshold) {
    state.flow = null; state.step = undefined; state.cart = [];
    await createHandoff(top ? 'low_confidence' : 'kb_not_found');
    return withVoice(say(t(language, 'checkStore')), 'handoff_pending', confidence, 'kb_not_found');
  }
  const relevant = chunks.filter((c) => c.score >= Math.max(0.25, top.score * 0.6));
  const context = relevant.map((c) => c.content).join('\n---\n');
  const generated = await ai.generateText(
    `CONTEXT:\n${context}\nQUESTION: ${text}\nAnswer the customer question using ONLY the context above ` +
    `(translate facts from the context into the customer's language as needed; keep prices/numbers exact). ` +
    `If the context does not contain the answer, reply with exactly: NO_ANSWER. ` +
    `Reply in the customer's exact language and dialect (detected tag: ${language} — a hint; mirror the ` +
    `QUESTION's language/dialect), friendly and short (2-3 sentences), like a shop assistant. ` +
    `Never invent prices, hours or policies.`,
    { system: `You are the WhatsApp assistant for ${store.name}.` },
  ).catch(() => ({ ok: false } as const));
  const rawAnswer = generated.ok && generated.text?.trim() ? generated.text.trim() : '';
  if (!rawAnswer || /^NO_ANSWER\b/.test(rawAnswer)) {
    // Ungrounded or AI provider failed: never invent, never copy raw
    // context in the wrong language — hand off to the owner instead.
    // (Demo mode with no key: extractive answer is the documented demo.)
    if (ai.name === 'demo' && rawAnswer) return withVoice(say(rawAnswer), 'bot', confidence, 'kb_answer');
    state.flow = null; state.step = undefined; state.cart = [];
    await createHandoff(rawAnswer ? 'kb_not_found' : 'ai_provider_failed');
    return withVoice(say(t(language, 'checkStore')), 'handoff_pending', confidence, rawAnswer ? 'kb_not_found' : 'ai_error');
  }
  return withVoice(say(rawAnswer), 'bot', confidence, 'kb_answer');
}

// ---------------- helpers ----------------
type ProductRow = typeof schema.products.$inferSelect;
async function activeProducts(db: DB, storeId: string): Promise<ProductRow[]> {
  const rows = await db.select().from(schema.products).where(eq(schema.products.storeId, storeId));
  return rows.filter((p) => p.active);
}
const serviceList = (s: StoreSettings) => s.bookingServices.map((x, i) => `${i + 1}. ${x}`).join('\n');
function pickFromList(list: string[], text: string): string | null {
  const n = parseInt(asciiDigits(text).trim(), 10);
  if (!Number.isNaN(n) && n >= 1 && n <= list.length) return list[n - 1];
  const lower = text.toLowerCase();
  return list.find((x) => lower.includes(x.toLowerCase())) ??
    list.find((x) => tokenize(x).some((tok) => lower.includes(tok))) ?? null;
}
function pickProduct(products: ProductRow[], text: string): ProductRow | null {
  const n = parseInt(asciiDigits(text).trim(), 10);
  if (/^\d+$/.test(asciiDigits(text).trim()) && n >= 1 && n <= products.length) return products[n - 1];
  return bestProductMatch(products, text);
}
function bestProductMatch(products: ProductRow[], text: string, strict = false): ProductRow | null {
  const lower = text.toLowerCase(); const qTokens = new Set(tokenize(text));
  let best: ProductRow | null = null; let bestScore = 0;
  for (const p of products) {
    if (lower.includes(p.name.toLowerCase())) return p;
    if (strict) {
      // Price questions: require most of the product NAME to be present.
      // One shared word ("Aurora") must not hijack a service/KB question
      // ("Aurora Glow Facial" service vs "Aurora Glow Cream" product).
      const nameTokens = tokenize(p.name);
      const hit = nameTokens.filter((tok) => qTokens.has(tok)).length;
      const score = nameTokens.length ? hit / nameTokens.length : 0;
      if (hit >= 2 && score >= 0.99 && score > bestScore) { bestScore = score; best = p; }
      continue;
    }
    const score = tokenize(`${p.name} ${p.category} ${p.description}`).filter((tok) => qTokens.has(tok)).length;
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return bestScore > 0 ? best : null;
}
async function slotTaken(db: DB, storeId: string, date: string, time: string, service: string): Promise<boolean> {
  const rows = await db.select().from(schema.bookings).where(and(
    eq(schema.bookings.storeId, storeId), eq(schema.bookings.date, date),
    eq(schema.bookings.time, time), eq(schema.bookings.service, service)));
  return rows.some((r) => r.status === 'pending' || r.status === 'confirmed');
}
async function alternativeSlots(
  db: DB, storeId: string, date: string, time: string, service: string,
  hours: { open: string; close: string },
): Promise<string[]> {
  const alts: string[] = [];
  for (const delta of [60, -60, 120, -120, 180]) {
    const cand = toMinutes(time) + delta;
    if (cand < toMinutes(hours.open) || cand >= toMinutes(hours.close)) continue;
    const candStr = fromMinutes(cand);
    if (!(await slotTaken(db, storeId, date, candStr, service))) alts.push(candStr);
    if (alts.length >= 3) break;
  }
  return alts;
}
function bookingQuestion(lang: Lang, settings: StoreSettings, state: FlowState, contact: ContactRow): string {
  switch (state.step) {
    case 'phone': return t(lang, 'askPhone', { name: state.booking?.name ?? '', phone: contact.phone });
    case 'service': return t(lang, 'askService', { list: serviceList(settings) });
    case 'date': return t(lang, 'askDate', { example: addDays(todayISO(), 1) });
    case 'time': {
      const hours = (state.booking?.date && hoursForDate(settings, state.booking.date)) ||
        (typeof (settings.workingHours as { open?: string }).open === 'string'
          ? { open: (settings.workingHours as { open: string }).open, close: (settings.workingHours as { close?: string }).close ?? '18:00' }
          : { open: '09:00', close: '18:00' });
      return t(lang, 'askTime', hours);
    }
    case 'notes': return t(lang, 'askNotes');
    default: return t(lang, 'askName');
  }
}
function orderSummary(lang: Lang, state: FlowState, currency: string): string {
  const cart = state.cart ?? [];
  const items = cart.map((i) => `• ${i.name} ×${i.qty} — ${i.qty * i.price} ${currency}`).join('\n');
  const total = cart.reduce((s, i) => s + i.qty * i.price, 0);
  const fulfillment = state.fulfillment === 'delivery'
    ? t(lang, 'deliveryTo', { address: state.address ?? '' })
    : t(lang, 'pickupLine');
  return t(lang, 'orderSummary', { items, total, currency, fulfillment });
}
