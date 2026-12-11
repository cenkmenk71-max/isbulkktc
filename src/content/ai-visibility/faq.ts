import type { AppLocale } from "@/i18n/routing";

/**
 * Frequently asked questions, written per language from the product's own
 * published copy. There is no machine translation here: the Turkish and English
 * answers restate the exact sentences the about/contact/packages pages already
 * ship (`AboutPage.realityBody`, `PackagesMeta.description`,
 * `ContactPage.*`), and the remaining five languages were written directly in their respective languages. Nothing claims a feature the site does not have — payment
 * really is off-site by IBAN, the directory really is a searchable record
 * set, and the support channels are the ones the footer renders.
 *
 * The questions are the ones answer engines are actually asked about this site:
 * who runs it, what it does, where it operates, what it costs, and how to
 * reach a human.
 */

export type FaqEntry = {
  question: string;
  answer: string;
  /**
   * Alternative phrasings the deterministic support matcher also accepts. A
   * visitor rarely types the canonical question — they write "hangi ilçelerde"
   * or "paket fiyatları" — and each near-miss the matcher cannot place is handed
   * to the model. These aliases keep the common paraphrases in-process, where
   * the reply is instant, free and cannot hallucinate. Matching only: never
   * rendered, and never emitted as JSON-LD or in the brief.
   */
  paraphrases?: readonly string[];
};

export const faqByLocale: Record<AppLocale, readonly FaqEntry[]> = {
  tr: [
    {
      question: "İşBul KKTC nedir?",
      paraphrases: ["işbul nedir", "bu site nedir", "platform nedir", "ne işe yarar"],
      answer:
        "İşBul KKTC, Kuzey Kıbrıs Türk Cumhuriyeti için geliştirilen bir iş ve kariyer platformudur. İş arayanlar ilanları arar ve başvurur; işverenler ilan yayınlar ve başvuruları yönetir.",
    },
    {
      question: "Hangi bölgelerde hizmet veriyor?",
      paraphrases: ["hangi ilçelerde", "hangi bölgeler", "hangi şehirlerde", "hizmet bölgeleri", "hangi ilçeler", "kaç ilçe", "kaç bölge", "hangi illerde", "nerede hizmet veriyorsunuz", "hangi bölgede"],
      answer:
        "Platform, Kuzey Kıbrıs'ın altı ilçesini kapsar: Lefkoşa, Gazimağusa, Girne, Güzelyurt, İskele ve Lefke.",
    },
    {
      question: "İlan yayınlamak ve başvurmak ücretli mi?",
      paraphrases: ["ücretli", "ücretsiz", "fiyat", "fiyatlar", "ücret", "ücretler", "fiyat nedir", "fiyatlar nedir", "fiyatlarınız nedir", "ücret nedir", "ücretler nedir", "ücretleriniz nedir", "fiyatlar ne kadar", "ücretler ne kadar", "kaç para", "ne kadar ödeyeceğim", "ne kadar öderim", "ücret alıyor musunuz", "para alıyor musunuz", "para ödemem gerekiyor mu", "başvuru ücretsiz mi", "ilan ücretli mi", "ilan paketleri", "ilan paketi", "işveren ilan paketi", "işveren ilan paketleri", "paket fiyatları", "ilan paket fiyatları", "fiyat listesi", "ilan fiyatları", "ne kadar ücret", "başvuru ücretli mi", "paketleri nereden görebilirim"],
      answer:
        "İş arayanlar için ilan arama ve başvuru ücretsizdir. İşverenler ilan paketlerini inceler; ödeme web sitesinde alınmaz, IBAN ve ödeme talimatı paket görüşmesi sonrası e-posta veya WhatsApp gibi kanallardan özel olarak iletilir.",
    },
    {
      question: "Şirket rehberindeki kayıtlar doğrulanmış mı?",
      paraphrases: ["şirketler doğrulanmış mı", "rehber doğrulanmış mı", "şirket rehberi nedir", "kayıtlar doğrulanmış mı", "şirket bilgileri güvenilir mi"],
      answer:
        "Şirket rehberi kayıtları aramaya açar; listelenmek, şirketin İşBul KKTC tarafından doğrulandığı anlamına gelmez.",
    },
    {
      question: "İşBul KKTC'ye nasıl ulaşabilirim?",
      paraphrases: ["nasıl ulaşabilirim", "iletişim bilgileri", "iletişim bilgileriniz", "telefon numarası", "telefon numaranız", "e-posta adresi", "e-posta adresiniz", "destek kanalları", "size nasıl ulaşırım", "bize nasıl ulaşabilirim", "whatsapp numarası"],
      answer:
        "E-posta (info@isbulkktc.com), telefon veya WhatsApp üzerinden ulaşabilirsiniz. Destek kanalları sitenin alt bilgisinde ve iletişim sayfasında listelenir.",
    },
    {
      question: "Platform hangi dilleri destekliyor?",
      paraphrases: ["hangi diller", "dil desteği", "hangi dilleri destekliyor", "kaç dil", "diller neler", "hangi dilde", "hangi dillerde", "site hangi dillerde", "site hangi dilleri destekliyor"],
      answer:
        "Arayüz yedi dilde sunulur: Türkçe, İngilizce, Rusça, Yunanca, Farsça, Almanca ve İbranice.",
    },
  ],
  en: [
    {
      question: "What is İşBul KKTC?",
      paraphrases: ["what is this site", "what does this site do", "what is isbul", "about the platform"],
      answer:
        "İşBul KKTC is a jobs and careers platform built for the Turkish Republic of Northern Cyprus. Job seekers search listings and apply; employers publish vacancies and manage applications.",
    },
    {
      question: "Which areas does it cover?",
      paraphrases: ["which districts", "which cities", "coverage areas", "which areas", "where do you operate", "how many districts"],
      answer:
        "The platform covers the six districts of Northern Cyprus: Nicosia, Famagusta, Kyrenia, Morphou, Trikomo and Lefka.",
    },
    {
      question: "Does it cost anything to post or apply?",
      paraphrases: ["free", "price", "prices", "cost", "costs", "fees", "pricing", "is it free", "how much is it", "what does it cost", "how much does it cost", "how much is posting", "what are the prices", "do you charge", "how much do you charge", "what do you charge", "cost of posting a job", "listing prices", "job packages", "package prices", "posting fee", "is posting free"],
      answer:
        "Searching and applying is free for job seekers. Employers review job packages; payment is not collected on the website — IBAN details and payment instructions are shared privately by email or WhatsApp after discussing the package.",
    },
    {
      question: "Are the directory listings verified?",
      paraphrases: ["are companies verified", "is the directory reliable", "company directory", "verified companies"],
      answer:
        "The company directory makes records searchable; a listing does not mean İşBul KKTC has verified that company.",
    },
    {
      question: "How can I contact İşBul KKTC?",
      paraphrases: ["how to reach you", "phone number", "email address", "support channels", "contact details"],
      answer:
        "By email (info@isbulkktc.com), phone or WhatsApp. The support channels are listed in the site footer and on the contact page.",
    },
    {
      question: "Which languages does the platform support?",
      paraphrases: ["which languages", "language support", "what languages", "how many languages"],
      answer:
        "The interface is available in seven languages: Turkish, English, Russian, Greek, Persian, German and Hebrew.",
    },
  ],
  de: [
    {
      question: "Was ist İşBul KKTC?",
      paraphrases: ["was ist das", "was macht die plattform", "was ist isbul"],
      answer:
        "İşBul KKTC ist eine Job- und Karriereplattform für die Türkische Republik Nordzypern. Arbeitssuchende durchsuchen Anzeigen und bewerben sich; Arbeitgeber veröffentlichen Stellen und verwalten Bewerbungen.",
    },
    {
      question: "Welche Gebiete werden abgedeckt?",
      paraphrases: ["welche gebiete", "welche bezirke", "welche städte", "abgedeckte gebiete"],
      answer:
        "Die Plattform umfasst die sechs Bezirke Nordzyperns: Nikosia, Famagusta, Kyrenia, Morphou, Trikomo und Lefka.",
    },
    {
      question: "Kostet das Veröffentlichen oder Bewerben etwas?",
      paraphrases: ["anzeigenpakete", "kostenlos", "kosten", "ist es kostenlos", "was kostet es", "wie viel kostet", "preis", "preise", "gebühr", "wie viel kostet es"],
      answer:
        "Die Suche und die Bewerbung sind für Arbeitssuchende kostenlos. Arbeitgeber sehen sich Anzeigenpakete an; die Zahlung erfolgt nicht auf der Website — Bankdaten und Anweisungen werden nach Besprechung des Pakets privat per E-Mail oder WhatsApp mitgeteilt.",
    },
    {
      question: "Sind die Verzeichniseinträge geprüft?",
      paraphrases: ["sind firmen geprüft", "ist das verzeichnis zuverlässig"],
      answer:
        "Das Unternehmensverzeichnis macht Einträge durchsuchbar; ein Eintrag bedeutet nicht, dass İşBul KKTC das Unternehmen geprüft hat.",
    },
    {
      question: "Wie kann ich İşBul KKTC kontaktieren?",
      paraphrases: ["wie erreiche ich euch", "e-mail-adresse", "support-kanäle", "telefonnummer", "kontaktdaten"],
      answer:
        "Per E-Mail (info@isbulkktc.com), Telefon oder WhatsApp. Die Support-Kanäle sind im Footer der Website und auf der Kontaktseite aufgeführt.",
    },
    {
      question: "Welche Sprachen unterstützt die Plattform?",
      paraphrases: ["welche sprachen", "wie viele sprachen"],
      answer:
        "Die Oberfläche ist in sieben Sprachen verfügbar: Türkisch, Englisch, Russisch, Griechisch, Persisch, Deutsch und Hebräisch.",
    },
  ],
  fa: [
    {
      question: "İşBul KKTC چیست؟",
      paraphrases: ["این سایت چیست", "این پلتفرم چه کار می‌کند"],
      answer:
        "İşBul KKTC یک پلتفرم کاریابی و مسیر شغلی است که برای جمهوری ترک قبرس شمالی ساخته شده است. کارجویان آگهی‌ها را جست‌وجو و درخواست می‌دهند؛ کارفرمایان آگهی منتشر می‌کنند و درخواست‌ها را مدیریت می‌کنند.",
    },
    {
      question: "این پلتفرم کدام مناطق را پوشش می‌دهد؟",
      paraphrases: ["کدام مناطق", "کدام شهرها"],
      answer:
        "این پلتفرم شش شهرستان قبرس شمالی را پوشش می‌دهد: نیکوزیا، فاماگوستا، گیرنه، مورفو، ترکومو و لفکه.",
    },
    {
      question: "ثبت آگهی یا درخواست هزینه دارد؟",
      paraphrases: ["رایگان", "هزینه", "رایگان است", "چقدر هزینه دارد", "بسته‌های آگهی", "هزینه دارد", "قیمت", "قیمت‌ها", "هزینه ثبت آگهی"],
      answer:
        "جست‌وجو و درخواست برای کارجویان رایگان است. کارفرمایان بسته‌های آگهی را بررسی می‌کنند؛ پرداخت در وب‌سایت انجام نمی‌شود و اطلاعات IBAN پس از گفتگو درباره بسته، از طریق ایمیل یا واتساپ به‌صورت خصوصی ارسال می‌شود.",
    },
    {
      question: "اطلاعات فهرست شرکت‌ها تأیید شده است؟",
      paraphrases: ["شرکت‌ها تأیید شده‌اند", "فهرست شرکت‌ها", "فهرست معتبر"],
      answer:
        "فهرست شرکت‌ها امکان جست‌وجوی اطلاعات را می‌دهد؛ ثبت یک شرکت به‌معنای تأیید آن توسط İşBul KKTC نیست.",
    },
    {
      question: "چگونه می‌توانم با İşBul KKTC تماس بگیرم؟",
      paraphrases: ["چگونه تماس بگیرم", "شماره تلفن", "کانال‌های پشتیبانی", "اطلاعات تماس"],
      answer:
        "از طریق ایمیل (info@isbulkktc.com)، تلفن یا واتساپ. کانال‌های پشتیبانی در پاورقی وب‌سایت و صفحه تماس فهرست شده‌اند.",
    },
    {
      question: "پلتفرم از چه زبان‌هایی پشتیبانی می‌کند؟",
      paraphrases: ["چه زبان‌هایی", "پشتیبانی زبان", "چند زبان"],
      answer:
        "رابط کاربری به هفت زبان ارائه می‌شود: ترکی، انگلیسی، روسی، یونانی، فارسی، آلمانی و عبری.",
    },
  ],
  ru: [
    {
      question: "Что такое İşBul KKTC?",
      paraphrases: ["что это за сайт", "что делает платформа"],
      answer:
        "İşBul KKTC — платформа для поиска работы и построения карьеры в Турецкой Республике Северного Кипра. Соискатели ищут вакансии и откликаются; работодатели публикуют вакансии и управляют откликами.",
    },
    {
      question: "Какие районы охватывает платформа?",
      paraphrases: ["какие районы", "какие города", "охват районов"],
      answer:
        "Платформа охватывает шесть районов Северного Кипра: Никосия, Фамагуста, Кирения, Морфу, Трикомо и Лефка.",
    },
    {
      question: "Платное ли размещение вакансий или отклики?",
      paraphrases: ["бесплатно", "цена", "стоимость", "это бесплатно", "сколько стоит", "пакеты вакансий", "стоимость размещения"],
      answer:
        "Поиск и отклики для соискателей бесплатны. Работодатели изучают пакеты вакансий; оплата не взимается на сайте — реквизиты и инструкции передаются лично по электронной почте или WhatsApp после обсуждения пакета.",
    },
    {
      question: "Проверены ли записи в каталоге?",
      paraphrases: ["компании проверены", "каталог надежен", "каталог компаний"],
      answer:
        "Каталог позволяет искать записи; наличие записи не означает, что İşBul KKTC проверил компанию.",
    },
    {
      question: "Как связаться с İşBul KKTC?",
      paraphrases: ["как с вами связаться", "номер телефона", "электронная почта", "каналы поддержки"],
      answer:
        "По электронной почте (info@isbulkktc.com), телефону или WhatsApp. Каналы поддержки указаны в подвале сайта и на странице контактов.",
    },
    {
      question: "Какие языки поддерживает платформа?",
      paraphrases: ["какие языки", "поддержка языков", "сколько языков"],
      answer:
        "Интерфейс доступен на семи языках: турецком, английском, русском, греческом, персидском, немецком и иврите.",
    },
  ],
  el: [
    {
      question: "Τι είναι το İşBul KKTC;",
      paraphrases: ["τι είναι αυτό το site", "τι κάνει η πλατφόρμα"],
      answer:
        "Το İşBul KKTC είναι μια πλατφόρμα εργασίας και καριέρας για την Τουρκική Δημοκρατία της Βόρειας Κύπρου. Οι αναζητούντες εργασία αναζητούν αγγελίες και υποβάλλουν αιτήσεις· οι εργοδότες δημοσιεύουν θέσεις και διαχειρίζονται τις αιτήσεις.",
    },
    {
      question: "Ποιες περιοχές καλύπτει;",
      paraphrases: ["ποιες περιοχές", "ποιες πόλεις", "κάλυψη περιοχών"],
      answer:
        "Η πλατφόρμα καλύπτει τις έξι επαρχίες της Βόρειας Κύπρου: Λευκωσία, Αμμόχωστο, Κερύνεια, Μόρφου, Τρίκωμο και Λεύκα.",
    },
    {
      question: "Υπάρχει χρέωση για δημοσίευση ή αίτηση;",
      paraphrases: ["δωρεάν", "κόστος", "τιμή", "είναι δωρεάν", "πόσο κοστίζει", "πακέτα αγγελιών"],
      answer:
        "Η αναζήτηση και η υποβολή αίτησης είναι δωρεάν για τους αναζητούντες εργασία. Οι εργοδότες εξετάζουν τα πακέτα αγγελιών· η πληρωμή δεν γίνεται στον ιστότοπο — τα στοιχεία IBAN και οι οδηγίες κοινοποιούνται ιδιωτικά μέσω email ή WhatsApp μετά τη συζήτηση του πακέτου.",
    },
    {
      question: "Οι εγγραφές του καταλόγου είναι επαληθευμένες;",
      paraphrases: ["οι εταιρείες είναι επαληθευμένες", "κατάλογος εταιρειών", "αξιόπιστος κατάλογος"],
      answer:
        "Ο κατάλογος εταιρειών επιτρέπει την αναζήτηση εγγραφών· μια εγγραφή δεν σημαίνει ότι το İşBul KKTC έχει επαληθεύσει την εταιρεία.",
    },
    {
      question: "Πώς μπορώ να επικοινωνήσω με το İşBul KKTC;",
      paraphrases: ["πώς να επικοινωνήσω", "κανάλια υποστήριξης"],
      answer:
        "Μέσω email (info@isbulkktc.com), τηλεφώνου ή WhatsApp. Τα κανάλια υποστήριξης αναφέρονται στο υποσέλιδο του ιστοτόπου και στη σελίδα επικοινωνίας.",
    },
    {
      question: "Ποιες γλώσσες υποστηρίζει η πλατφόρμα;",
      paraphrases: ["ποιες γλώσσες", "υποστήριξη γλωσσών", "πόσες γλώσσες"],
      answer:
        "Η διεπαφή είναι διαθέσιμη σε επτά γλώσσες: τουρκικά, αγγλικά, ρωσικά, ελληνικά, περσικά, γερμανικά και εβραϊκά.",
    },
  ],
  he: [
    {
      question: "מה זה İşBul KKTC?",
      paraphrases: ["מהו האתר הזה", "מה עושה הפלטפורמה", "מה זה איסבול"],
      answer:
        "İşBul KKTC היא פלטפורמת משרות וקריירה שנבנתה עבור הרפובליקה הטורקית של צפון קפריסין. מחפשי עבודה מחפשים מודעות ומגישים מועמדות; מעסיקים מפרסמים משרות ומנהלים מועמדויות.",
    },
    {
      question: "אילו אזורים הפלטפורמה מכסה?",
      paraphrases: ["אילו אזורים", "אילו ערים"],
      answer:
        "הפלטפורמה מכסה את ששת המחוזות של צפון קפריסין: ניקוסיה, פמגוסטה, קירניה, מורפו, טריקומו ולפקה.",
    },
    {
      question: "האם פרסום משרה או הגשת מועמדות כרוכים בתשלום?",
      paraphrases: ["חינם", "תשלום", "עלות", "כמה זה עולה", "חבילות משרות", "עלות פרסום משרה"],
      answer:
        "חיפוש והגשת מועמדות חינם למחפשי עבודה. מעסיקים בוחנים חבילות משרות; התשלום לא נגבה באתר — פרטי IBAN והוראות תשלום משותפים באופן פרטי במייל או בווטסאפ לאחר דיון בחבילה.",
    },
    {
      question: "האם הרישומים במדריך החברות אומתו?",
      paraphrases: ["האם החברות אומתו", "מדריך החברות", "מדריך אמין"],
      answer:
        "מדריך החברות מאפשר חיפוש רישומים; רישום אינו פירושו ש-İşBul KKTC אימת את החברה.",
    },
    {
      question: "כיצד אוכל ליצור קשר עם İşBul KKTC?",
      paraphrases: ["כיצד אוכל ליצור קשר", "מספר טלפון", "ערוצי תמיכה", "פרטי קשר"],
      answer:
        "במייל (info@isbulkktc.com), טלפון או ווטסאפ. ערוצי התמיכה רשומים בתחתית האתר ובדף צור קשר.",
    },
    {
      question: "אילו שפות הפלטפורמה תומכת?",
      paraphrases: ["אילו שפות", "תמיכה בשפות", "כמה שפות"],
      answer:
        "הממשק זמין בשבע שפות: טורקית, אנגלית, רוסית, יוונית, פרסית, גרמנית ועברית.",
    },
  ],
};

/**
 * Section headings for the on-page FAQ block, per language, so the rendered
 * markup carries the same language as the JSON-LD `FAQPage` next to it.
 */
export const faqSectionByLocale: Record<
  AppLocale,
  { kicker: string; title: string; lead: string }
> = {
  tr: {
    kicker: "SIKÇA SORULAN SORULAR",
    title: "İşBul KKTC hakkında sık sorulan sorular",
    lead: "Platformun ne yaptığı, hangi bölgeleri kapsadığı ve nasıl iletişime geçileceğine dair kısa yanıtlar.",
  },
  en: {
    kicker: "FREQUENTLY ASKED QUESTIONS",
    title: "Frequently asked questions about İşBul KKTC",
    lead: "Short answers about what the platform does, which areas it covers and how to get in touch.",
  },
  de: {
    kicker: "HÄUFIGE FRAGEN",
    title: "Häufige Fragen zu İşBul KKTC",
    lead: "Kurze Antworten darauf, was die Plattform leistet, welche Gebiete sie abdeckt und wie Sie uns erreichen.",
  },
  fa: {
    kicker: "پرسش‌های پرتکرار",
    title: "پرسش‌های پرتکرار درباره İşBul KKTC",
    lead: "پاسخ‌های کوتاه درباره کارکرد پلتفرم، مناطق تحت پوشش و راه‌های تماس.",
  },
  ru: {
    kicker: "ЧАСТЫЕ ВОПРОСЫ",
    title: "Частые вопросы об İşBul KKTC",
    lead: "Краткие ответы о том, что делает платформа, какие районы охватывает и как связаться.",
  },
  el: {
    kicker: "ΣΥΧΝΕΣ ΕΡΩΤΗΣΕΙΣ",
    title: "Συχνές ερωτήσεις για το İşBul KKTC",
    lead: "Σύντομες απαντήσεις για το τι κάνει η πλατφόρμα, ποιες περιοχές καλύπτει και πώς να επικοινωνήσετε.",
  },
  he: {
    kicker: "שאלות נפוצות",
    title: "שאלות נפוצות על İşBul KKTC",
    lead: "תשובות קצרות על מה הפלטפורמה עושה, באילו אזורים היא פועלת וכיצד ליצור קשר.",
  },
};

/**
 * ISO date the AI-visibility content was last authored. Bump it when the FAQ
 * copy or the brief changes so `dateModified` stays truthful.
 */
export const AI_VISIBILITY_UPDATED = "2026-11-06";

/**
 * A short, quotable summary of the platform per language, used as the opening
 * paragraph of the machine-readable brief so an answer engine can lift one
 * sentence without parsing the whole page.
 */
export const siteSummaryByLocale: Record<AppLocale, string> = {
  tr: "İşBul KKTC, Kuzey Kıbrıs Türk Cumhuriyeti için bir iş ve kariyer platformudur; altı ilçede ilan arama, başvuru ve işveren ilan yönetimi sunar.",
  en: "İşBul KKTC is a jobs and careers platform for the Turkish Republic of Northern Cyprus, offering job search, applications and employer vacancy management across its six districts.",
  de: "İşBul KKTC ist eine Job- und Karriereplattform für die Türkische Republik Nordzypern mit Stellensuche, Bewerbungen und Stellenverwaltung in ihren sechs Bezirken.",
  fa: "İşBul KKTC یک پلتفرم کاریابی و مسیر شغلی برای جمهوری ترک قبرس شمالی است که جست‌وجوی کار، ارسال درخواست و مدیریت آگهی را در شش شهرستان ارائه می‌دهد.",
  ru: "İşBul KKTC — платформа для поиска работы и карьеры в Турецкой Республике Северного Кипра: поиск вакансий, отклики и управление вакансиями в шести районах.",
  el: "Το İşBul KKTC είναι μια πλατφόρμα εργασίας και καριέρας για την Τουρκική Δημοκρατία της Βόρειας Κύπρου, με αναζήτηση θέσεων, αιτήσεις και διαχείριση αγγελιών στις έξι επαρχίες της.",
  he: "İşBul KKTC היא פלטפורמת משרות וקריירה עבור הרפובליקה הטורקית של צפון קפריסין, עם חיפוש משרות, הגשת מועמדות וניהול משרות מעסיקים בשבעת מחוזותיה.",
};
