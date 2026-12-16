/**
 * Localized copy for company profile submission and review notification emails.
 *
 * When an employer submits a company profile for administrator review,
 * two emails are sent:
 * 1. Welcome email to the employer with next steps
 * 2. Admin notification with full company details for record-keeping
 *
 * 7 locales: tr, en, ru, el, fa, de, he
 */

import {
  resolveEmailLocale,
  type EmailLocale,
} from "../../../supabase/functions/_shared/email-copy.ts";

export type CompanyProfileVerifiedEmailCopy = {
  /** Sent to the employer after their profile submission is recorded. */
  employerSubject: string;
  employerHeading: string;
  employerLead: string;
  employerDetailsHeading: string;
  employerCompanyLabel: string;
  employerCategoriesLabel: string;
  employerWebsiteLabel: string;
  employerContactLabel: string;
  employerAddressLabel: string;
  employerNextStepsHeading: string;
  employerNextSteps: string[];
  employerCta: string;
  employerCtaUrl: string;
  employerSupportNote: string;
  /** Sent to the admin inbox (info@isbulkktc.com) for record-keeping. */
  adminSubject: string;
  adminHeading: string;
  adminLead: string;
  adminDetailsHeading: string;
  adminCompanyLabel: string;
  adminCategoriesLabel: string;
  adminWebsiteLabel: string;
  adminContactLabel: string;
  adminAddressLabel: string;
  adminSubmittedByLabel: string;
  adminReviewLink: string;
  adminReviewLinkText: string;
};

const COPY: Record<EmailLocale, CompanyProfileVerifiedEmailCopy> = {
  tr: {
    employerSubject: "Şirket profil başvurunuz alındı — İşBul KKTC",
    employerHeading: "Şirket profiliniz incelemeye alındı",
    employerLead: "Şirket bilgileriniz bize ulaştı. Profiliniz henüz doğrulanmadı veya yayına alınmadı; yönetici incelemesi tamamlandığında size bilgi vereceğiz.",
    employerDetailsHeading: "Profil özeti",
    employerCompanyLabel: "Şirket",
    employerCategoriesLabel: "Kategoriler",
    employerWebsiteLabel: "Web sitesi",
    employerContactLabel: "İletişim",
    employerAddressLabel: "Adres",
    employerNextStepsHeading: "Sonraki adım: Şirket doğrulaması ve ilan paketi",
    employerNextSteps: ["Şirket profilinizin doğrulanmasını bekleyin","Onaydan sonra ilan paketini ve 1, 7 veya 30 günlük ilan süresini seçin","Ödemeyi yalnızca web sitesinde gösterilen IBAN hesabına yapın. Havale bildiriminiz banka hareketi yönetici tarafından doğrulandıktan sonra paket etkinleşir."],
    employerCta: "Şirket paneline git",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "Herhangi bir sorunuz olursa info@isbulkktc.com adresinden bize ulaşabilirsiniz.",
    adminSubject: "Yeni şirket profili inceleme bekliyor",
    adminHeading: "Yeni şirket profili inceleme kuyruğunda",
    adminLead: "Aşağıdaki şirket profili işveren tarafından gönderildi ve yönetici incelemesini bekliyor.",
    adminDetailsHeading: "Şirket detayları",
    adminCompanyLabel: "Şirket",
    adminCategoriesLabel: "Kategoriler",
    adminWebsiteLabel: "Web sitesi",
    adminContactLabel: "İletişim",
    adminAddressLabel: "Adres",
    adminSubmittedByLabel: "Oluşturan",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "Yönetim panelinde şirket profillerini görüntüle",
  },
  en: {
    employerSubject: "Your company profile submission was received — İşBul KKTC",
    employerHeading: "Your company profile is under review",
    employerLead: "We have received your company details. Your profile has not yet been verified or published. We will notify you after the administrator completes the review.",
    employerDetailsHeading: "Profile summary",
    employerCompanyLabel: "Company",
    employerCategoriesLabel: "Categories",
    employerWebsiteLabel: "Website",
    employerContactLabel: "Contact",
    employerAddressLabel: "Address",
    employerNextStepsHeading: "Next steps: verification and a listing package",
    employerNextSteps: ["Wait for your company profile to be verified","After approval, choose a listing package and a 1, 7 or 30-day listing duration","Pay only to the IBAN shown on the website. Your package is activated after an administrator verifies the bank transfer against the bank statement."],
    employerCta: "Go to company dashboard",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "If you have any questions, contact us at info@isbulkktc.com.",
    adminSubject: "New company profile awaiting review",
    adminHeading: "A new company profile is awaiting review",
    adminLead: "The following company profile was submitted by an employer and is waiting for administrator review.",
    adminDetailsHeading: "Company details",
    adminCompanyLabel: "Company",
    adminCategoriesLabel: "Categories",
    adminWebsiteLabel: "Website",
    adminContactLabel: "Contact",
    adminAddressLabel: "Address",
    adminSubmittedByLabel: "Created by",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "View company profiles in admin panel",
  },
  ru: {
    employerSubject: "Заявка на профиль компании получена — İşBul KKTC",
    employerHeading: "Профиль вашей компании находится на проверке",
    employerLead: "Мы получили данные вашей компании. Профиль ещё не проверен и не опубликован. Мы сообщим вам после завершения проверки администратором.",
    employerDetailsHeading: "Сводка профиля",
    employerCompanyLabel: "Компания",
    employerCategoriesLabel: "Категории",
    employerWebsiteLabel: "Веб-сайт",
    employerContactLabel: "Контакты",
    employerAddressLabel: "Адрес",
    employerNextStepsHeading: "Следующие шаги: проверка и пакет объявлений",
    employerNextSteps: ["Дождитесь проверки профиля компании","После одобрения выберите пакет и срок публикации объявления: 1, 7 или 30 дней","Оплачивайте только на IBAN, указанный на сайте. Пакет активируется после того, как администратор сверит перевод с банковской выпиской."],
    employerCta: "Перейти в панель компании",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "Если у вас есть вопросы, напишите нам на info@isbulkktc.com.",
    adminSubject: "Новый профиль компании ожидает проверки",
    adminHeading: "Новый профиль компании ожидает проверки",
    adminLead: "Работодатель отправил следующий профиль компании; он ожидает проверки администратора.",
    adminDetailsHeading: "Детали компании",
    adminCompanyLabel: "Компания",
    adminCategoriesLabel: "Категории",
    adminWebsiteLabel: "Веб-сайт",
    adminContactLabel: "Контакты",
    adminAddressLabel: "Адрес",
    adminSubmittedByLabel: "Создано пользователем",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "Просмотреть профили компаний в админ-панели",
  },
  el: {
    employerSubject: "Η υποβολή του εταιρικού σας προφίλ παραλήφθηκε — İşBul KKTC",
    employerHeading: "Το εταιρικό σας προφίλ βρίσκεται υπό έλεγχο",
    employerLead: "Λάβαμε τα στοιχεία της εταιρείας σας. Το προφίλ δεν έχει ακόμη επαληθευτεί ή δημοσιευτεί. Θα σας ενημερώσουμε μόλις ολοκληρωθεί ο έλεγχος από διαχειριστή.",
    employerDetailsHeading: "Περίληψη προφίλ",
    employerCompanyLabel: "Εταιρεία",
    employerCategoriesLabel: "Κατηγορίες",
    employerWebsiteLabel: "Ιστότοπος",
    employerContactLabel: "Επικοινωνία",
    employerAddressLabel: "Διεύθυνση",
    employerNextStepsHeading: "Επόμενα βήματα: επαλήθευση και πακέτο αγγελιών",
    employerNextSteps: ["Περιμένετε να επαληθευτεί το εταιρικό σας προφίλ","Μετά την έγκριση, επιλέξτε πακέτο και διάρκεια αγγελίας 1, 7 ή 30 ημερών","Πληρώστε μόνο στον IBAN που εμφανίζεται στον ιστότοπο. Το πακέτο ενεργοποιείται αφού ο διαχειριστής επαληθεύσει τη μεταφορά στην τραπεζική κατάσταση."],
    employerCta: "Μετάβαση στον εταιρικό πίνακα",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "Αν έχετε οποιαδήποτε ερώτηση, επικοινωνήστε μαζί μας στο info@isbulkktc.com.",
    adminSubject: "Νέο εταιρικό προφίλ αναμένει έλεγχο",
    adminHeading: "Νέο εταιρικό προφίλ αναμένει έλεγχο",
    adminLead: "Ο εργοδότης υπέβαλε το παρακάτω εταιρικό προφίλ και αναμένει έλεγχο διαχειριστή.",
    adminDetailsHeading: "Στοιχεία εταιρείας",
    adminCompanyLabel: "Εταιρεία",
    adminCategoriesLabel: "Κατηγορίες",
    adminWebsiteLabel: "Ιστότοπος",
    adminContactLabel: "Επικοινωνία",
    adminAddressLabel: "Διεύθυνση",
    adminSubmittedByLabel: "Δημιουργήθηκε από",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "Προβολή προφίλ εταιρειών στον πίνακα διαχείρισης",
  },
  fa: {
    employerSubject: "درخواست پروفایل شرکت شما دریافت شد — İşBul KKTC",
    employerHeading: "پروفایل شرکت شما در حال بررسی است",
    employerLead: "اطلاعات شرکت شما دریافت شد. پروفایل شما هنوز تأیید یا منتشر نشده است. پس از پایان بررسی مدیر، به شما اطلاع خواهیم داد.",
    employerDetailsHeading: "خلاصه پروفایل",
    employerCompanyLabel: "شرکت",
    employerCategoriesLabel: "دسته‌ها",
    employerWebsiteLabel: "وب‌سایت",
    employerContactLabel: "تماس",
    employerAddressLabel: "نشانی",
    employerNextStepsHeading: "مراحل بعدی: تأیید و انتخاب بسته آگهی",
    employerNextSteps: ["منتظر تأیید پروفایل شرکت خود بمانید","پس از تأیید، بسته آگهی و مدت ۱، ۷ یا ۳۰ روزه را انتخاب کنید","فقط به IBAN نمایش‌داده‌شده در وب‌سایت پرداخت کنید. بسته پس از تطبیق حواله با صورت‌حساب بانکی توسط مدیر فعال می‌شود."],
    employerCta: "رفتن به پنل شرکت",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "در صورت هرگونه سوال، با ما از طریق info@isbulkktc.com تماس بگیرید.",
    adminSubject: "پروفایل جدید شرکت در انتظار بررسی",
    adminHeading: "پروفایل جدید شرکت در صف بررسی است",
    adminLead: "پروفایل زیر توسط کارفرما ارسال شده و منتظر بررسی مدیر است.",
    adminDetailsHeading: "جزئیات شرکت",
    adminCompanyLabel: "شرکت",
    adminCategoriesLabel: "دسته‌ها",
    adminWebsiteLabel: "وب‌سایت",
    adminContactLabel: "تماس",
    adminAddressLabel: "نشانی",
    adminSubmittedByLabel: "ایجادکننده",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "مشاهده پروفایل‌های شرکت در پنل مدیریت",
  },
  de: {
    employerSubject: "Ihr Firmenprofil wurde zur Prüfung eingereicht — İşBul KKTC",
    employerHeading: "Ihr Firmenprofil wird geprüft",
    employerLead: "Wir haben Ihre Unternehmensdaten erhalten. Ihr Profil wurde noch nicht bestätigt oder veröffentlicht. Wir informieren Sie, sobald die administrative Prüfung abgeschlossen ist.",
    employerDetailsHeading: "Profilübersicht",
    employerCompanyLabel: "Unternehmen",
    employerCategoriesLabel: "Kategorien",
    employerWebsiteLabel: "Website",
    employerContactLabel: "Kontakt",
    employerAddressLabel: "Adresse",
    employerNextStepsHeading: "Nächste Schritte: Prüfung und Anzeigenpaket",
    employerNextSteps: ["Warten Sie, bis Ihr Firmenprofil bestätigt wurde","Wählen Sie nach der Freigabe ein Anzeigenpaket und eine Laufzeit von 1, 7 oder 30 Tagen","Zahlen Sie ausschließlich an die auf der Website angezeigte IBAN. Ihr Paket wird aktiviert, nachdem ein Administrator die Überweisung mit dem Kontoauszug abgeglichen hat."],
    employerCta: "Zum Firmen-Dashboard",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "Bei Fragen kontaktieren Sie uns unter info@isbulkktc.com.",
    adminSubject: "Neues Firmenprofil wartet auf Prüfung",
    adminHeading: "Neues Firmenprofil wartet auf Prüfung",
    adminLead: "Das folgende Firmenprofil wurde von einem Arbeitgeber eingereicht und wartet auf die administrative Prüfung.",
    adminDetailsHeading: "Firmendetails",
    adminCompanyLabel: "Unternehmen",
    adminCategoriesLabel: "Kategorien",
    adminWebsiteLabel: "Website",
    adminContactLabel: "Kontakt",
    adminAddressLabel: "Adresse",
    adminSubmittedByLabel: "Erstellt von",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "Firmenprofile im Admin-Bereich anzeigen",
  },
  he: {
    employerSubject: "בקשת פרופיל החברה התקבלה — İşBul KKTC",
    employerHeading: "פרופיל החברה שלך נמצא בבדיקה",
    employerLead: "קיבלנו את פרטי החברה שלך. הפרופיל עדיין לא אומת או פורסם. נודיע לך לאחר שהמנהל ישלים את הבדיקה.",
    employerDetailsHeading: "סיכום הפרופיל",
    employerCompanyLabel: "חברה",
    employerCategoriesLabel: "קטגוריות",
    employerWebsiteLabel: "אתר אינטרנט",
    employerContactLabel: "פרטי קשר",
    employerAddressLabel: "כתובת",
    employerNextStepsHeading: "השלבים הבאים: אימות ובחירת חבילת פרסום",
    employerNextSteps: ["יש להמתין לאימות פרופיל החברה","לאחר האישור, בחר חבילת פרסום ומשך מודעה של יום אחד, 7 ימים או 30 ימים","יש לשלם רק לחשבון ה-IBAN שמוצג באתר. החבילה תופעל לאחר שמנהל יאמת את ההעברה מול דף חשבון הבנק."],
    employerCta: "מעבר ללוח החברה",
    employerCtaUrl: "/company/dashboard",
    employerSupportNote: "לשאלות ניתן לפנות אלינו בכתובת info@isbulkktc.com.",
    adminSubject: "פרופיל חברה חדש ממתין לבדיקה",
    adminHeading: "פרופיל חברה חדש ממתין לבדיקה",
    adminLead: "פרופיל החברה הבא נשלח על ידי מעסיק וממתין לבדיקה של מנהל.",
    adminDetailsHeading: "פרטי החברה",
    adminCompanyLabel: "חברה",
    adminCategoriesLabel: "קטגוריות",
    adminWebsiteLabel: "אתר אינטרנט",
    adminContactLabel: "פרטי קשר",
    adminAddressLabel: "כתובת",
    adminSubmittedByLabel: "נוצר על ידי",
    adminReviewLink: "/admin/company-profiles",
    adminReviewLinkText: "צפייה בפרופילי החברות בלוח הניהול",
  },
};

export function getCompanyProfileVerifiedCopy(
  locale: string | null | undefined,
): CompanyProfileVerifiedEmailCopy {
  return COPY[resolveEmailLocale(locale)];
}