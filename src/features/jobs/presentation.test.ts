import assert from "node:assert/strict";
import test from "node:test";
import { cleanPublicJobText } from "./presentation";

test("cleanPublicJobText removes internal source-verification notes", () => {
  assert.equal(
    cleanPublicJobText(
      "Kaynak ilanda Girne irtibat telefonu belirtilmiştir; şirketin resmî iletişim sayfasıyla eşleşmektedir.",
    ),
    null,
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
    cleanPublicJobText("Müşteri taleplerini yanıtlayın. Müşteri taleplerini yanıtlayın."),
    "Müşteri taleplerini yanıtlayın.",
  );
});

test("cleanPublicJobText preserves substantive job copy", () => {
  assert.equal(
    cleanPublicJobText("Siparişleri takip edin. Excel ve ERP sistemlerini kullanın."),
    "Siparişleri takip edin.\nExcel ve ERP sistemlerini kullanın.",
  );
});

test("cleanPublicJobText returns null for empty content", () => {
  assert.equal(cleanPublicJobText("   "), null);
  assert.equal(cleanPublicJobText(null), null);
});
