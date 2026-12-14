import assert from "node:assert/strict";
import test from "node:test";
import {
  hasResumeDraftContent,
  parseResumeText,
} from "../../src/features/candidates/resume-parser";

test("resume parser extracts supported English headings without guessing personal data", () => {
  const draft = parseResumeText(
    [
      "Alex Example",
      "Professional Title: Product Designer",
      "Location: Kyrenia",
      "Skills",
      "Figma, user research; Prototyping",
      "Experience",
      "Product Designer | Example Studio",
      "Designed accessible digital products.",
      "Education",
      "Example University",
      "Bachelor of Design",
      "Languages",
      "English, Turkish",
      "Certifications",
      "Accessibility Foundations | Example Academy",
    ].join("\n"),
  );

  assert.equal(draft.headline, "Product Designer");
  assert.equal(draft.location, "Kyrenia");
  assert.deepEqual(draft.skills, ["Figma", "user research", "Prototyping"]);
  assert.deepEqual(draft.experience, [
    {
      role: "Product Designer",
      organization: "Example Studio",
      location: "",
      startDate: "",
      endDate: "",
      description: "Designed accessible digital products.",
    },
  ]);
  assert.deepEqual(draft.education?.[0], {
    institution: "Example University",
    qualification: "Bachelor of Design",
    field: "",
    startDate: "",
    endDate: "",
    description: "",
  });
  assert.deepEqual(draft.languages, [
    { name: "İngilizce", proficiency: "B1" },
    { name: "Türkçe", proficiency: "B1" },
  ]);
  assert.deepEqual(draft.certifications, [
    {
      name: "Accessibility Foundations",
      issuer: "Example Academy",
      issueDate: "",
      expiryDate: "",
    },
  ]);
  assert.equal(hasResumeDraftContent(draft), true);
});

test("resume parser recognizes Turkish headings and trims duplicate skills", () => {
  const draft = parseResumeText(
    [
      "Mesleki Başlık: Yazılım Geliştirici",
      "Beceriler",
      "TypeScript, React, typescript",
      "İş Deneyimi",
      "Ürün geliştirme ve ekip çalışması",
      "Eğitim",
      "Örnek Üniversitesi",
    ].join("\n"),
  );

  assert.equal(draft.headline, "Yazılım Geliştirici");
  assert.deepEqual(draft.skills, ["TypeScript", "React"]);
  assert.equal(draft.experience?.[0]?.description, "Ürün geliştirme ve ekip çalışması");
  assert.equal(draft.education?.[0]?.institution, "Örnek Üniversitesi");
});

test("resume parser supports Persian section labels and leaves unknown text untouched", () => {
  const draft = parseResumeText(
    [
      "عنوان حرفه‌ای: طراح محصول",
      "مهارت‌ها",
      "طراحی محصول، پژوهش کاربر",
      "تجربه کاری",
      "توسعه محصولات دیجیتال",
    ].join("\n"),
  );

  assert.equal(draft.headline, "طراح محصول");
  assert.deepEqual(draft.skills, ["طراحی محصول", "پژوهش کاربر"]);
  assert.equal(draft.experience?.[0]?.description, "توسعه محصولات دیجیتال");
  
  const emptyDraft = parseResumeText("Alex Example\nalex@example.test");
  assert.equal(emptyDraft.cvFullText?.includes("Alex Example"), true);
  assert.equal(emptyDraft.cvFullText?.includes("alex@example.test"), true);
  assert.equal(hasResumeDraftContent({}), false);
});

test("infers every section from a Turkish CV that has no headings", () => {
  const draft = parseResumeText(
    [
      "AHMET YILMAZ",
      "Kıdemli Yazılım Geliştirici",
      "Lefkoşa",
      "ahmet@example.com",
      "0533 000 0000",
      "",
      "ABC Yazılım - Kıdemli Geliştirici - 2020-2024",
      "XYZ Ltd - Geliştirici - 2017-2020",
      "",
      "Doğu Akdeniz Üniversitesi - Bilgisayar Mühendisliği - 2016",
      "",
      "React, Node.js, PostgreSQL, Docker",
    ].join("\n"),
  );

  assert.equal(draft.headline, "Kıdemli Yazılım Geliştirici");
  assert.equal(draft.location, "Lefkoşa");
  assert.equal(draft.phone, "0533 000 0000");
  assert.deepEqual(draft.skills, ["React", "Node.js", "PostgreSQL", "Docker"]);
  assert.deepEqual(draft.experience, [
    {
      role: "Kıdemli Geliştirici",
      organization: "ABC Yazılım",
      location: "",
      startDate: "2020",
      endDate: "2024",
      description: "",
    },
    {
      role: "Geliştirici",
      organization: "XYZ Ltd",
      location: "",
      startDate: "2017",
      endDate: "2020",
      description: "",
    },
  ]);
  assert.equal(draft.education?.[0]?.institution, "Doğu Akdeniz Üniversitesi");
  assert.equal(draft.education?.[0]?.qualification, "Bilgisayar Mühendisliği");
});

test("extracts a labeled phone from the candidate contact section, not employer history", () => {
  const draft = parseResumeText(
    [
      "AHMET YILMAZ",
      "PERSONAL INFORMATION",
      "Mobile: +90 (533) 123 45 67",
      "Email: ahmet@example.com",
      "EXPERIENCE",
      "Acme Ltd - Developer - 2020 - 2024",
      "Phone: +90 392 123 45 67",
      "REFERENCES",
      "Phone: +44 7700 900123",
    ].join("\n"),
  );

  assert.equal(draft.phone, "+90 (533) 123 45 67");
  assert.equal(draft.experience?.[0]?.role, "Developer");
  assert.equal(JSON.stringify(draft.experience).includes("392 123 45 67"), false);
  assert.equal(hasResumeDraftContent(parseResumeText("Phone: +90 533 123 45 67")), true);
});

test("extracts labelled candidate phones across supported CV languages", () => {
  const cases = [
    ["Telefon: +90 533 123 45 67", "+90 533 123 45 67"],
    ["Mobile: +44 7700 900123", "+44 7700 900123"],
    ["Телефон: +7 916 123-45-67", "+7 916 123-45-67"],
    ["Τηλέφωνο: +30 691 234 5678", "+30 691 234 5678"],
    ["تلفن: +98 912 345 6789", "+98 912 345 6789"],
    ["Telefonnummer: +49 151 23456789", "+49 151 23456789"],
    ["טלפון: +972 50 123 4567", "+972 50 123 4567"],
  ] as const;

  for (const [line, expected] of cases) {
    const draft = parseResumeText(["Alex Example", line].join("\n"));
    assert.equal(draft.phone, expected, `failed to extract ${line}`);
  }
});

test("extracts technical skills from a structured skills section and stops at Projects", () => {
  // Sanitized text extracted from the uploaded three-page CV. Personal name,
  // phone, e-mail, location and photograph are deliberately excluded.
  const realCvSkillsPage = [
    "TEKNİK BECERİLER",
    "Programlama Dilleri",
    "JavaScript (ES6+), TypeScript, Python, PHP, C#, C, C++, Ruby, SQL, Assembly",
    "Web Framework & Kütüphaneleri",
    "Next.js 14 (App Router), React.js, ASP.NET, Django, Ruby on Rails",
    "Backend Mimari Yaklaşımları",
    "Framework'süz Düz HTML + PHP Şablonlama (Template Engine-Free), Sayfa Bazlı Klasik PHP Mimarisi, Include Tabanlı Bileşen Sistemi Mimarisi, Array-Based / Config-Driven İçerik Yönetimi (Headless CMS Mantığında Merkezi Yapılandırma)",
    "Frontend / Ön Yüz Teknolojileri",
    "HTML5, CSS3, Tailwind CSS, Vanilla JavaScript (Özel Debounce/Throttle, Mobil Menü ve Sayaç Animasyonları), Sürükle-Bırak Destekli Before/After Karşılaştırma Sürgüsü, Kütüphanesiz Saf Tasarım, AOS, Font Awesome, Google Fonts",
    "Veritabanları",
    "Supabase (PostgreSQL), MySQL",
    "API & Entegrasyonlar",
    "REST APIs, SMTP Services, WhatsApp Business API, PHP mail() Fonksiyonu, readfile()",
    "Ağ ve Bilgi Güvenliği",
    "SNMP Protokolü, Şifreleme Yöntemleri ve Protokolleri, Wireshark, Rate Limiting, CSP, HSTS, X-Frame-Options",
    "İçerik Yönetim Sistemleri (CMS)",
    "WordPress, Joomla, Drupal, Craft CMS, DotNetNuke (DNN)",
    "Runtime / Sunucu Ortamları",
    "Node.js, PHP 8.x, Apache",
    "Deploy & Otomasyon",
    "Vercel, cPanel, GitHub Actions",
    "Yapay Zeka & Otomasyon",
    "Groq AI, AI Agent-Based Systems, Task-Based Automation, Autonomous Task Chains",
    "AI İş Akışları",
    "Idea-to-Content Pipeline, Text-to-Visual Pipeline, Visual-to-Video Pipeline",
    "Üretken Yapay Zeka Araçları",
    "ChatGPT, Claude, Gemini, Midjourney, DALL-E, Leonardo AI, Krea AI",
    "Tasarım & Multimedya",
    "Adobe Photoshop, Illustrator, InDesign, CorelDRAW, Canva, CapCut",
    "Ofis & Verimlilik Araçları",
    "MS Office, Adobe Acrobat Reader, Outlook Yönetimi",
    "PROJELER",
    "aksdegerleme.com — Gayrimenkul Değerleme Platformu",
    "Full-Stack Geliştirici",
    "Teknolojiler: Next.js 14, TypeScript, Tailwind CSS, Supabase",
  ].join("\n");

  const draft = parseResumeText(realCvSkillsPage);
  const skills = draft.skills ?? [];

  assert.ok(skills.length >= 30, "expected a substantive skills list, received " + skills.length + ": " + JSON.stringify(skills));
  for (const expected of [
    "JavaScript (ES6+)",
    "TypeScript",
    "Python",
    "PHP",
    "Next.js 14 (App Router)",
    "React.js",
    "Tailwind CSS",
    "Supabase (PostgreSQL)",
    "WhatsApp Business API",
    "Wireshark",
    "Rate Limiting",
    "CSP",
    "SNMP Protokolü",
  ]) {
    assert.ok(skills.some((skill) => skill.startsWith(expected)), "missing CV skill: " + expected);
  }
  assert.equal(skills.some((skill) => /PROJELER|aksdegerleme\.com|Full-Stack Geliştirici/i.test(skill)), false);
});

test("parses skills in both columns and keeps the left skills column after right-column Projects begins", () => {
  // Sanitized text layout modeled on the uploaded CV's two-column PDF pages.
  // The actual name, phone, e-mail, address, photo and project names are omitted.
  const twoColumnCv = [
    "Skills                                       YAPAY ZEKA ARAÇLARI",
    "Programlama ve Web Geliştirme                Metin üretimi ve içerik geliştirme",
    "HTML                                         ChatGPT-Claude-Gemini",
    "JavaScript                                   Görsel üretim ve tasarım",
    "PHP                                          Midjourney-DALL-E-Leonardo-AI Krea AI",
    "Web Tasarım ve Grafik                       Video üretim ve post prodüksiyon",
    "Adobe Photoshop                             Runway ML-Pika-CapCut",
    "İçerik Yönetim Sistemleri                   Agent Yapıları ve AI Pipeline",
    "WordPress                                    Content Agent",
    "Donanım:                                     Pipeline Yapıları",
    "Donanım test programlarının kullanımı       Idea to Content Pipeline",
    "Sensörler-Diyotlar                          Projeler",
    "•Teknik Beceriler:                          Sample project portfolio entry",
    "•Teorik Beceriler:",
    "Algoritma ve Programlama Mantığı",
    "Yapay Zeka Temelleri",
    "Work History",
  ].join("\\n");

  const draft = parseResumeText(twoColumnCv);
  const skills = draft.skills ?? [];

  for (const expected of [
    "HTML",
    "JavaScript",
    "PHP",
    "Adobe Photoshop",
    "ChatGPT-Claude-Gemini",
    "Content Agent",
    "Idea to Content Pipeline",
    "Algoritma ve Programlama Mantığı",
    "Yapay Zeka Temelleri",
  ]) {
    assert.ok(
      skills.some((skill) => skill.startsWith(expected)),
      "missing two-column CV skill: " + expected,
    );
  }
  assert.equal(
    skills.some((skill) => /Projeler|Sample project portfolio entry/i.test(skill)),
    false,
    "right-column project content must not leak into left-column skills",
  );
});

test("infers sections from an English CV that has no headings", () => {
  const draft = parseResumeText(
    [
      "JOHN SMITH",
      "Senior Software Engineer",
      "London, UK | john@example.com",
      "",
      "Acme Corp - Senior Engineer - 2019 - Present",
      "Beta Ltd - Engineer - 2016 - 2019",
      "",
      "University of Cyprus - BSc Computer Science - 2016",
      "",
      "Python, Django, AWS",
    ].join("\n"),
  );

  assert.equal(draft.headline, "Senior Software Engineer");
  assert.deepEqual(draft.skills, ["Python", "Django", "AWS"]);
  assert.deepEqual(draft.experience, [
    {
      role: "Senior Engineer",
      organization: "Acme Corp",
      location: "",
      startDate: "2019",
      endDate: "Present",
      description: "",
    },
    {
      role: "Engineer",
      organization: "Beta Ltd",
      location: "",
      startDate: "2016",
      endDate: "2019",
      description: "",
    },
  ]);
  assert.equal(draft.education?.[0]?.institution, "University of Cyprus");
});

test("splits a multi-job experience section into one entry per job", () => {
  const draft = parseResumeText(
    [
      "MEHMET DEMİR",
      "Muhasebeci",
      "Girne",
      "",
      "İŞ TECRÜBESİ",
      "ABC Ltd - Muhasebeci - 2021 - Halen",
      "DEF A.Ş. - Muhasebe Asistanı - 2018 - 2021",
      "GHI Şti. - Stajyer - 2017 - 2018",
    ].join("\n"),
  );

  assert.equal(draft.experience?.length, 3);
  assert.deepEqual(
    draft.experience?.map((entry) => [
      entry.role,
      entry.organization,
      entry.startDate,
      entry.endDate,
    ]),
    [
      ["Muhasebeci", "ABC Ltd", "2021", "Halen"],
      ["Muhasebe Asistanı", "DEF A.Ş.", "2018", "2021"],
      ["Stajyer", "GHI Şti.", "2017", "2018"],
    ],
  );
});

test("does not treat a date range as a phone number", () => {
  const draft = parseResumeText(
    [
      "AYŞE KAYA",
      "Tasarımcı",
      "",
      "DENEYİM",
      "ABC Yazılım - Tasarımcı - 2019-2023",
    ].join("\n"),
  );

  assert.equal(draft.experience?.length, 1);
  assert.equal(draft.experience?.[0]?.role, "Tasarımcı");
  assert.equal(draft.experience?.[0]?.organization, "ABC Yazılım");
  assert.equal(draft.experience?.[0]?.startDate, "2019");
  assert.equal(draft.experience?.[0]?.endDate, "2023");
});

test("keeps an unmatched free-text CV from inventing categories", () => {
  const draft = parseResumeText("Just a single short line");
  assert.equal(draft.cvFullText, "Just a single short line");
  assert.equal(Object.keys(draft).filter(k => k !== "cvFullText").length, 0);
  assert.equal(hasResumeDraftContent(draft), false);
});
