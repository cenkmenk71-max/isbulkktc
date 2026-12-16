/**
 * Localized copy for the newer email families — listing published, CV received,
 * sales/lead and engagement. Kept in its own module so the original
 * `email-copy.ts` contract stays stable and the two can be reviewed apart.
 *
 * Same contract as `email-copy.ts`: every locale implements the whole type, so a
 * missing translation is a compile error rather than a silent English fallback.
 */

import { resolveEmailLocale, type EmailLocale } from "./email-copy.ts";

export type EmailCopyExtras = {
  jobPublished: {
    subject: string;
    heading: string;
    lead: string;
    steps: string[];
    cta: string;
  };
  resume: {
    subject: string;
    heading: string;
    lead: string;
    steps: string[];
    cta: string;
    /** Shown when the candidate imported a file into an existing profile. */
    updateSubject: string;
    updateHeading: string;
    updateLead: string;
  };
  sales: {
    /** Sent to the person who asked for a quote. */
    ackSubject: string;
    ackHeading: string;
    ackLead: string;
    ackCta: string;
    /** Sent to the team inbox. */
    teamSubject: string;
    teamHeading: string;
    leadLabel: string;
    planLabel: string;
    durationLabel: string;
    messageLabel: string;
    replyCta: string;
  };
  engagement: {
    subject: string;
    heading: string;
    lead: string;
    jobsHeading: string;
    cta: string;
    /** Plain-text line for a job row in the digest. */
    jobRow: string;
    unsubscribeLabel: string;
  };
  jobMatch: {
    subject: string;
    lead: string;
    companyHeading: string;
    matchScoreHeading: string;
    matchScoreLabel: string;
    cta: string;
  };
  labels: {
    profileLabel: string;
    jobLabel: string;
    companyLabel: string;
  };
};

const tr: EmailCopyExtras = {
  jobPublished: {
    subject: "İlanınız yayında",
    heading: "İlanınız yayına alındı",
    lead: "İlanınız onaylandı ve artık İşBul KKTC üzerinde adaylara görünüyor.",
    steps: [
      "İlanı aday gözüyle kontrol edin",
      "Başvuruları işveren panelinden izleyin",
      "Öne çıkan adaylarla hızlıca iletişime geçin",
    ],
    cta: "İlanı görüntüle",
  },
  resume: {
    subject: "Özgeçmişiniz alındı",
    heading: "Özgeçmişiniz profilize eklendi",
    lead: "Yüklediğiniz özgeçmişi profilinize aktardık. Bilgilerinizi kontrol edip tamamlayabilirsiniz.",
    steps: [
      "Aktarılan deneyim ve eğitim bilgilerini gözden geçirin",
      "Eksik alanları tamamlayın",
      "Profilinizi işverenlere açık hale getirin",
    ],
    cta: "Profilimi kontrol et",
    updateSubject: "Özgeçmişiniz güncellendi",
    updateHeading: "Özgeçmiş bilgileriniz güncellendi",
    updateLead: "Yüklediğiniz özgeçmiş profilinize işlendi ve güncel bilgileriniz kaydedildi.",
  },
  sales: {
    ackSubject: "Teklif talebiniz alındı",
    ackHeading: "Teklif talebiniz bize ulaştı",
    ackLead: "Kurumsal ilan paketi talebiniz için teşekkür ederiz. Ekibimiz kapsamı netleştirmek için en kısa sürede dönecek.",
    ackCta: "Paketleri inceleyin",
    teamSubject: "Yeni kurumsal teklif talebi",
    teamHeading: "Yeni teklif talebi alındı",
    leadLabel: "Şirket / Yetkili",
    planLabel: "Paket",
    durationLabel: "İlan süresi",
    messageLabel: "Not",
    replyCta: "Teklif talebine e-posta ile yanıt ver",
  },
  engagement: {
    subject: "Yeni iş ilanları yayında!",
    heading: "İşBul KKTC'de yeni fırsatlar",
    lead: "Yeni yayımlanan iş ilanlarına göz atın ve size uygun pozisyona başvurun.",
    jobsHeading: "Yeni iş ilanları",
    cta: "İlanları görüntüle",
    jobRow: "{title} · {company}",
    unsubscribeLabel: "Abonelikten çık",
  },
  jobMatch: {
    subject: "{company} · Yeni ilan eşleşmesi",
    lead: "{company} yeni bir ilan yayımladı ve bu ilan yeteneklerinizle eşleşiyor.",
    companyHeading: "Şirket",
    matchScoreHeading: "Eşleşme puanı",
    matchScoreLabel: "{score}/100",
    cta: "İlanı incele",
  },
  labels: {
    profileLabel: "Profil",
    jobLabel: "İlan",
    companyLabel: "Şirket",
  },
};

const en: EmailCopyExtras = {
  jobPublished: {
    subject: "Your listing is live",
    heading: "Your listing is now live",
    lead: "Your listing was approved and is now visible to candidates on İşBul KKTC.",
    steps: [
      "Preview the listing as a candidate sees it",
      "Track applications from your employer dashboard",
      "Reach out to strong candidates quickly",
    ],
    cta: "View listing",
  },
  resume: {
    subject: "We received your CV",
    heading: "Your CV was added to your profile",
    lead: "We imported the CV you uploaded into your profile. Review the details and finish anything missing.",
    steps: [
      "Check the imported experience and education",
      "Complete the missing fields",
      "Make your profile visible to employers",
    ],
    cta: "Review my profile",
    updateSubject: "Your CV was updated",
    updateHeading: "Your CV details were updated",
    updateLead: "The CV you uploaded was applied to your profile and your details are saved.",
  },
  sales: {
    ackSubject: "We received your quote request",
    ackHeading: "Your quote request reached us",
    ackLead: "Thanks for your interest in a corporate listing package. Our team will get back to you shortly to confirm the scope.",
    ackCta: "Explore packages",
    teamSubject: "New corporate quote request",
    teamHeading: "A new quote request arrived",
    leadLabel: "Company / contact",
    planLabel: "Package",
    durationLabel: "Listing duration",
    messageLabel: "Note",
    replyCta: "Reply to the quote request by email",
  },
  engagement: {
    subject: "New jobs are live!",
    heading: "Explore new opportunities on İşBul KKTC",
    lead: "Discover the latest published jobs and apply for a role that fits you.",
    jobsHeading: "Newly published jobs",
    cta: "View job openings",
    jobRow: "{title} · {company}",
    unsubscribeLabel: "Unsubscribe",
  },
  jobMatch: {
    subject: "{company} · New job match",
    lead: "{company} just posted a new listing that matches your skills.",
    companyHeading: "Company",
    matchScoreHeading: "Match score",
    matchScoreLabel: "{score}/100",
    cta: "View listing",
  },
  labels: {
    profileLabel: "Profile",
    jobLabel: "Job",
    companyLabel: "Company",
  },
};

const ru: EmailCopyExtras = {
  jobPublished: {
    subject: "Ваше объявление опубликовано",
    heading: "Ваше объявление опубликовано",
    lead: "Объявление одобрено и теперь видно соискателям на İşBul KKTC.",
    steps: [
      "Посмотрите объявление глазами соискателя",
      "Следите за откликами в кабинете работодателя",
      "Быстро связывайтесь с сильными кандидатами",
    ],
    cta: "Открыть объявление",
  },
  resume: {
    subject: "Мы получили ваше резюме",
    heading: "Резюме добавлено в профиль",
    lead: "Мы перенесли загруженное резюме в ваш профиль. Проверьте данные и дополните недостающее.",
    steps: [
      "Проверьте перенесённый опыт и образование",
      "Заполните пропущенные поля",
      "Сделайте профиль видимым для работодателей",
    ],
    cta: "Проверить профиль",
    updateSubject: "Ваше резюме обновлено",
    updateHeading: "Данные резюме обновлены",
    updateLead: "Загруженное резюме применено к профилю, данные сохранены.",
  },
  sales: {
    ackSubject: "Мы получили ваш запрос на смету",
    ackHeading: "Ваш запрос получен",
    ackLead: "Спасибо за интерес к корпоративному пакету объявлений. Мы скоро свяжемся, чтобы уточнить объём.",
    ackCta: "Смотреть пакеты",
    teamSubject: "Новый запрос корпоративного предложения",
    teamHeading: "Получен новый запрос",
    leadLabel: "Компания / контакт",
    planLabel: "Пакет",
    durationLabel: "Срок объявления",
    messageLabel: "Примечание",
    replyCta: "Ответить на запрос по электронной почте",
  },
  engagement: {
    subject: "Опубликованы новые вакансии!",
    heading: "Новые возможности на İşBul KKTC",
    lead: "Посмотрите недавно опубликованные вакансии и откликнитесь на подходящую должность.",
    jobsHeading: "Новые вакансии",
    cta: "Посмотреть вакансии",
    jobRow: "{title} · {company}",
    unsubscribeLabel: "Отписаться",
  },
  jobMatch: {
    subject: "{company} · Новое совпадение вакансии",
    lead: "{company} только что опубликовал новую вакансию, соответствующую вашим навыкам.",
    companyHeading: "Компания",
    matchScoreHeading: "Оценка совпадения",
    matchScoreLabel: "{score}/100",
    cta: "Открыть вакансию",
  },
  labels: {
    profileLabel: "Профиль",
    jobLabel: "Вакансия",
    companyLabel: "Компания",
  },
};

const el: EmailCopyExtras = {
  jobPublished: {
    subject: "Η αγγελία σας δημοσιεύτηκε",
    heading: "Η αγγελία σας είναι ενεργή",
    lead: "Η αγγελία εγκρίθηκε και είναι πλέον ορατή στους υποψηφίους στο İşBul KKTC.",
    steps: [
      "Δείτε την αγγελία όπως την βλέπει ο υποψήφιος",
      "Παρακολουθήστε τις αιτήσεις από τον πίνακα εργοδότη",
      "Επικοινωνήστε γρήγορα με δυνατούς υποψηφίους",
    ],
    cta: "Προβολή αγγελίας",
  },
  resume: {
    subject: "Λάβαμε το βιογραφικό σας",
    heading: "Το βιογραφικό προστέθηκε στο προφίλ σας",
    lead: "Εισαγάγαμε το βιογραφικό που ανεβάσατε στο προφίλ σας. Ελέγξτε τα στοιχεία και συμπληρώστε ό,τι λείπει.",
    steps: [
      "Ελέγξτε την εισαγόμενη εμπειρία και εκπαίδευση",
      "Συμπληρώστε τα κενά πεδία",
      "Κάντε το προφίλ ορατό στους εργοδότες",
    ],
    cta: "Έλεγχος προφίλ",
    updateSubject: "Το βιογραφικό σας ενημερώθηκε",
    updateHeading: "Τα στοιχεία του βιογραφικού ενημερώθηκαν",
    updateLead: "Το βιογραφικό που ανεβάσατε εφαρμόστηκε στο προφίλ και τα στοιχεία αποθηκεύτηκαν.",
  },
  sales: {
    ackSubject: "Λάβαμε το αίτημα προσφοράς σας",
    ackHeading: "Το αίτημά σας έφτασε σε εμάς",
    ackLead: "Ευχαριστούμε για το ενδιαφέρον σας σε εταιρικό πακέτο αγγελιών. Θα επικοινωνήσουμε σύντομα για το εύρος.",
    ackCta: "Δείτε τα πακέτα",
    teamSubject: "Νέο αίτημα εταιρικής προσφοράς",
    teamHeading: "Λήφθηκε νέο αίτημα προσφοράς",
    leadLabel: "Εταιρεία / επαφή",
    planLabel: "Πακέτο",
    durationLabel: "Διάρκεια αγγελίας",
    messageLabel: "Σημείωση",
    replyCta: "Απάντηση στο αίτημα μέσω email",
  },
  engagement: {
    subject: "Δημοσιεύτηκαν νέες θέσεις εργασίας!",
    heading: "Νέες ευκαιρίες στο İşBul KKTC",
    lead: "Δείτε τις πιο πρόσφατες θέσεις εργασίας και υποβάλετε αίτηση για μια θέση που σας ταιριάζει.",
    jobsHeading: "Νέες δημοσιευμένες θέσεις",
    cta: "Προβολή θέσεων εργασίας",
    jobRow: "{title} · {company}",
    unsubscribeLabel: "Διαγραφή",
  },
  jobMatch: {
    subject: "{company} · Νέα αντιστοίχιση θέσης",
    lead: "Η {company} appena δημοσίευσε νέα θέση που ταιριάζει στις δεξιότητες σας.",
    companyHeading: "Εταιρεία",
    matchScoreHeading: "Βαθμός αντιστοίχισης",
    matchScoreLabel: "{score}/100",
    cta: "Προβολή θέσης",
  },
  labels: {
    profileLabel: "Προφίλ",
    jobLabel: "Θέση",
    companyLabel: "Εταιρεία",
  },
};

const fa: EmailCopyExtras = {
  jobPublished: {
    subject: "آگهی شما منتشر شد",
    heading: "آگهی شما فعال شد",
    lead: "آگهی شما تأیید شد و اکنون برای نامزدها در İşBul KKTC قابل مشاهده است.",
    steps: [
      "آگهی را از دید یک نامزد بررسی کنید",
      "درخواست‌ها را از پنل کارفرما پیگیری کنید",
      "سریع با نامزدهای مناسب تماس بگیرید",
    ],
    cta: "مشاهده آگهی",
  },
  resume: {
    subject: "رزومه شما دریافت شد",
    heading: "رزومه به پروفایل شما افزوده شد",
    lead: "رزومه بارگذاری‌شده را به پروفایل شما منتقل کردیم. اطلاعات را بررسی و تکمیل کنید.",
    steps: [
      "سابقه و تحصیلات منتقل‌شده را بررسی کنید",
      "فیلدهای ناقص را تکمیل کنید",
      "پروفایل خود را برای کارفرمایان نمایان کنید",
    ],
    cta: "بررسی پروفایل",
    updateSubject: "رزومه شما به‌روزرسانی شد",
    updateHeading: "اطلاعات رزومه به‌روزرسانی شد",
    updateLead: "رزومه بارگذاری‌شده در پروفایل شما اعمال و اطلاعات ذخیره شد.",
  },
  sales: {
    ackSubject: "درخواست قیمت شما دریافت شد",
    ackHeading: "درخواست شما به ما رسید",
    ackLead: "از علاقه شما به بسته آگهی سازمانی سپاسگزاریم. تیم ما به‌زودی برای تعیین جزئیات تماس می‌گیرد.",
    ackCta: "مشاهده بسته‌ها",
    teamSubject: "درخواست جدید قیمت سازمانی",
    teamHeading: "درخواست قیمت جدید دریافت شد",
    leadLabel: "شرکت / مخاطب",
    planLabel: "بسته",
    durationLabel: "مدت آگهی",
    messageLabel: "یادداشت",
    replyCta: "پاسخ به درخواست از طریق ایمیل",
  },
  engagement: {
    subject: "آگهی‌های شغلی جدید منتشر شدند!",
    heading: "فرصت‌های تازه در İşBul KKTC",
    lead: "آگهی‌های تازه منتشرشده را ببینید و برای موقعیت مناسب خود درخواست دهید.",
    jobsHeading: "آگهی‌های شغلی تازه",
    cta: "مشاهده فرصت‌های شغلی",
    jobRow: "{title} · {company}",
    unsubscribeLabel: "لغو اشتراک",
  },
  jobMatch: {
    subject: "{company} · موقعیت جدید مطابقت‌یافته",
    lead: "{company} یک موقعیت جدید منتشر کرده که با مهارت‌های شما مطابقت دارد.",
    companyHeading: "شرکت",
    matchScoreHeading: "امتیاز مطابقت",
    matchScoreLabel: "{score}/100",
    cta: "مشاهده موقعیت",
  },
  labels: {
    profileLabel: "پروفایل",
    jobLabel: "موقعیت",
    companyLabel: "شرکت",
  },
};

const de: EmailCopyExtras = {
  jobPublished: {
    subject: "Ihre Anzeige ist online",
    heading: "Ihre Anzeige ist jetzt online",
    lead: "Ihre Anzeige wurde freigegeben und ist nun für Kandidaten auf İşBul KKTC sichtbar.",
    steps: [
      "Prüfen Sie die Anzeige aus Kandidatensicht",
      "Verfolgen Sie Bewerbungen im Arbeitgeber-Dashboard",
      "Kontaktieren Sie starke Kandidaten schnell",
    ],
    cta: "Anzeige ansehen",
  },
  resume: {
    subject: "Wir haben Ihren Lebenslauf erhalten",
    heading: "Ihr Lebenslauf wurde ins Profil übernommen",
    lead: "Wir haben den hochgeladenen Lebenslauf in Ihr Profil übernommen. Prüfen Sie die Angaben und ergänzen Sie Fehlendes.",
    steps: [
      "Prüfen Sie übernommene Erfahrung und Ausbildung",
      "Ergänzen Sie fehlende Felder",
      "Machen Sie Ihr Profil für Arbeitgeber sichtbar",
    ],
    cta: "Profil prüfen",
    updateSubject: "Ihr Lebenslauf wurde aktualisiert",
    updateHeading: "Ihre Lebenslauf-Angaben wurden aktualisiert",
    updateLead: "Der hochgeladene Lebenslauf wurde in Ihr Profil übernommen und gespeichert.",
  },
  sales: {
    ackSubject: "Wir haben Ihre Angebotsanfrage erhalten",
    ackHeading: "Ihre Anfrage ist bei uns eingegangen",
    ackLead: "Danke für Ihr Interesse an einem Firmen-Anzeigenpaket. Unser Team meldet sich in Kürze zum Umfang.",
    ackCta: "Pakete ansehen",
    teamSubject: "Neue Firmen-Angebotsanfrage",
    teamHeading: "Neue Angebotsanfrage eingegangen",
    leadLabel: "Firma / Kontakt",
    planLabel: "Paket",
    durationLabel: "Anzeigendauer",
    messageLabel: "Notiz",
    replyCta: "Per E-Mail auf die Angebotsanfrage antworten",
  },
  engagement: {
    subject: "Neue Stellen sind online!",
    heading: "Neue Chancen auf İşBul KKTC",
    lead: "Entdecken Sie die zuletzt veröffentlichten Stellen und bewerben Sie sich auf eine passende Position.",
    jobsHeading: "Neu veröffentlichte Stellen",
    cta: "Stellenangebote ansehen",
    jobRow: "{title} · {company}",
    unsubscribeLabel: "Abmelden",
  },
  jobMatch: {
    subject: "{company} · Neue Stellenübereinstimmung",
    lead: "{company} hat soeben eine neue Anzeige veröffentlicht, die zu Ihren Fähigkeiten passt.",
    companyHeading: "Unternehmen",
    matchScoreHeading: "Übereinstimmung",
    matchScoreLabel: "{score}/100",
    cta: "Anzeige ansehen",
  },
  labels: {
    profileLabel: "Profil",
    jobLabel: "Stelle",
    companyLabel: "Firma",
  },
};

const he: EmailCopyExtras = {
 jobPublished:{subject:"מודעת הדרושים שלכם פורסמה",heading:"המודעה שלכם פעילה כעת",lead:"המודעה אושרה וכעת היא גלויה למועמדים ב־İşBul KKTC.",steps:["בדקו את המודעה כפי שמועמד יראה אותה","עקבו אחר הפניות בלוח הבקרה למעסיקים","צרו קשר במהירות עם מועמדים מתאימים"],cta:"צפייה במודעה"},
 resume:{subject:"קיבלנו את קורות החיים שלכם",heading:"קורות החיים נוספו לפרופיל",lead:"העברנו את קובץ קורות החיים שהעליתם לפרופיל שלכם. בדקו את הפרטים והשלימו מידע חסר.",steps:["בדקו את הניסיון וההשכלה שיובאו","השלימו שדות חסרים","הפכו את הפרופיל לזמין למעסיקים"],cta:"בדיקת הפרופיל",updateSubject:"קורות החיים שלכם עודכנו",updateHeading:"פרטי קורות החיים עודכנו",updateLead:"קובץ קורות החיים שהעליתם הוחל בפרופיל והמידע נשמר."},
 sales:{ackSubject:"קיבלנו את בקשת הצעת המחיר שלכם",ackHeading:"הבקשה שלכם התקבלה",ackLead:"תודה על התעניינותכם בחבילת פרסום לארגונים. הצוות שלנו ייצור קשר בקרוב כדי לתאם את הפרטים.",ackCta:"עיון בחבילות",teamSubject:"בקשת הצעת מחיר ארגונית חדשה",teamHeading:"התקבלה בקשת הצעת מחיר חדשה",leadLabel:"חברה / איש קשר",planLabel:"חבילה",durationLabel:"משך פרסום המודעה",messageLabel:"הערה",replyCta:"מענה לבקשה בדוא״ל"},
 engagement: {subject:"משרות חדשות פורסמו!",heading:"הזדמנויות חדשות ב‑İşBul KKTC",lead:"עיינו במשרות שפורסמו לאחרונה והגישו מועמדות לתפקיד המתאים לכם.",jobsHeading:"משרות חדשות שפורסמו",cta:"צפייה במשרות",jobRow:"{title} · {company}",unsubscribeLabel:"הסרה מרשימת התפוצה"},
  jobMatch:{subject:"{company} · משרה חדשה המתאימה לכם",lead:"{company} פרסמה כעת משרה חדשה המתאימה לכישורים שלכם.",companyHeading:"חברה",matchScoreHeading:"ציון התאמה",matchScoreLabel:"{score}/100",cta:"צפייה במשרה"},
 labels:{profileLabel:"פרופיל",jobLabel:"משרה",companyLabel:"חברה"}
};
export const EMAIL_COPY_EXTRAS: Record<EmailLocale, EmailCopyExtras> = {
  tr,
  en,
  ru,
  el,
  fa,
  de,
  he,
};

export function getEmailCopyExtras(
  locale: string | null | undefined,
): EmailCopyExtras {
  return EMAIL_COPY_EXTRAS[resolveEmailLocale(locale)];
}
