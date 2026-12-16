import assert from "node:assert/strict";
import test from "node:test";
import { cleanPublicJobText, splitPublicJobCopySections } from "./presentation";

test("cleanPublicJobText removes internal source-verification notes", () => {
  assert.equal(
    cleanPublicJobText(
      "Kaynak ilanda Girne irtibat telefonu belirtilmiştir; şirketin resmî iletişim sayfasıyla eşleşmektedir.",
    ),
    null,
  );
});


test("cleanPublicJobText preserves phone and e-mail details as plain text", () => {
  assert.equal(
    cleanPublicJobText(
      "Müşteri taleplerini yanıtlayın.\nTelefon: +90 533 885 65 45.\nE-posta: jobs@example.com.",
    ),
    "Müşteri taleplerini yanıtlayın.\\nTelefon: +90 533 885 65 45.\\nE-posta: jobs@example.com.",
  );
});

test("cleanPublicJobText preserves dates and contact details while removing internal notes", () => {
  assert.equal(
    cleanPublicJobText(
      "Başvurular 26 Aralık 2026 tarihine kadar kabul edilir.\nTelefon: +90 533 885 65 45.\nE-posta: jobs@example.com.",
    ),
    "Başvurular 26 Aralık 2026 tarihine kadar kabul edilir.\\nTelefon: +90 533 885 65 45.\\nE-posta: jobs@example.com.",
  );
});

test("cleanPublicJobText keeps useful application directions and removes internal notes", () => {
  assert.equal(
    cleanPublicJobText(
      "Fotoğraflı CV’nizi WhatsApp üzerinden gönderin. İşveren işletmenin adı kaynak ilanda belirtilmemiştir.",
    ),
    "Fotoğraflı CV’nizi WhatsApp üzerinden gönderin.",
  );
});

test("cleanPublicJobText removes internal employer freshness checks", () => {
  assert.equal(
    cleanPublicJobText(
      "İş ilanı 26 Ekim 2026 tarihinde yayımlandı. Pozisyonun hâlen açık olup olmadığı işveren tarafından teyit edilmelidir.",
    ),
    "İş ilanı 26 Ekim 2026 tarihinde yayımlandı.",
  );
});

test("cleanPublicJobText removes exact repeated sentences", () => {
  assert.equal(
    cleanPublicJobText("Müşteri taleplerini yanıtlayın. Müşteri taleplerini yanıtlayın"),
    "Müşteri taleplerini yanıtlayın.",
  );
});

test("cleanPublicJobText preserves substantive job copy", () => {
  assert.equal(
    cleanPublicJobText("Siparişleri takip edin. Excel ve ERP sistemlerini kullanın."),
    "Siparişleri takip edin.\nExcel ve ERP sistemlerini kullanın.",
  );
});

test("splitPublicJobCopySections separates inline job headings and bullet lists", () => {
  assert.deepEqual(
    splitPublicJobCopySections(
      "Görev ve Sorumluluklar • Misafirleri güler yüzle karşılayın. • Siparişleri eksiksiz alın. Aranan Nitelikler • İletişim becerileri güçlü olmalı. • Ekip çalışmasına yatkın olmalı.",
    ),
    {
      description: null,
      responsibilities: [
        "Misafirleri güler yüzle karşılayın.",
        "Siparişleri eksiksiz alın.",
      ],
      requirements: [
        "İletişim becerileri güçlü olmalı.",
        "Ekip çalışmasına yatkın olmalı.",
      ],
    },
  );
});

test("splitPublicJobCopySections keeps introductory text and leaves unstructured descriptions intact", () => {
  assert.deepEqual(
    splitPublicJobCopySections(
      "Girne ofisinde çalışacak ekip arkadaşı arıyoruz. Görev ve Sorumluluklar • Müşteri taleplerini yanıtlayın.",
    ),
    {
      description: "Girne ofisinde çalışacak ekip arkadaşı arıyoruz.",
      responsibilities: ["Müşteri taleplerini yanıtlayın."],
      requirements: [],
    },
  );
});

test("cleanPublicJobText returns null for empty content", () => {
  assert.equal(cleanPublicJobText("   "), null);
  assert.equal(cleanPublicJobText(null), null);
});
