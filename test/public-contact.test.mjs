// Sitedeki iletişim formu (herkese açık) testleri: doğrulama, telefon, firma birleştirme, controller, CORS, hız sınırı.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const load = (p) => import(`../.test-build/modules/${p}.js`).then((m) => m.default ?? m);
const svc = await load("contact/public-contact.service");
const ctrl = await load("contact/public-contact.controller");

const valid = { name: "Ayşe Yılmaz", phone: "+90 532 123 45 67", email: "AYSE@ornek.com", company: "Örnek Klinik", website: "ornekklinik.com", service: "marka-ve-icerik", message: "Teklif istiyorum", page: "/cozumler/marka-ve-icerik", locale: "tr", hp: "" };
const fakeRes = () => ({ code: 0, body: null, headers: {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set(h) { Object.assign(this.headers, h); return this; }, end() { return this; } });
const fakeReq = (over = {}) => ({ headers: { origin: "https://www.istanbul.marketing" }, ip: `10.1.0.${Math.floor(Math.random() * 250)}`, ...over });
const memStore = (rows = {}) => ({ rows, async getAll() { return Object.entries(this.rows).map(([id, v]) => ({ id, ...v })); }, async getOne(_k, id) { return this.rows[id] ?? null; }, async put(_k, id, v) { this.rows[id] = v; } });

describe("İletişim formu doğrulaması", () => {
  it("geçerli girdiyi temizler", () => {
    const r = svc.validatePublicContactInput(valid);
    assert.equal(r.ok, true);
    assert.equal(r.data.phone, "0532 123 45 67");
    assert.equal(r.data.email, "ayse@ornek.com");
    assert.equal(r.data.website, "https://ornekklinik.com/");
    assert.equal(r.data.service, "marka-ve-icerik");
    assert.equal(r.data.page, "/cozumler/marka-ve-icerik");
  });
  it("yalnız ad ve telefon yeterli", () => {
    const r = svc.validatePublicContactInput({ name: "Ali", phone: "05321234567" });
    assert.equal(r.ok, true); assert.equal(r.data.locale, "tr"); assert.equal(r.data.website, "");
  });
  it("zorunlu alan ve biçim kurallarını uygular", () => {
    const code = (over) => svc.validatePublicContactInput({ ...valid, ...over }).code;
    assert.equal(code({ name: "A" }), "name_required");
    assert.equal(code({ name: "x".repeat(101) }), "name_required");
    assert.equal(code({ phone: "" }), "phone_required");
    assert.equal(code({ phone: "abc" }), "invalid_phone");
    assert.equal(code({ phone: "0123 456 78 90" }), "invalid_phone");
    assert.equal(code({ email: "yanlis" }), "invalid_email");
    assert.equal(code({ website: "javascript:alert(1)" }), "invalid_url");
    assert.equal(code({ service: "seo" }), "invalid_service");
    assert.equal(code({ message: "x".repeat(2001) }), "message_too_long");
    assert.equal(svc.validatePublicContactInput({ ...valid, page: "https://kotu.example" }).data.page, "");
  });
  it("bal küpü doluysa spam işaretler; İngilizce mesaj döner", () => {
    assert.equal(svc.validatePublicContactInput({ ...valid, hp: "bot" }).spam, true);
    const r = svc.validatePublicContactInput({ ...valid, locale: "en", phone: "" });
    assert.equal(svc.contactMessage(r.code, r.locale), "Please enter your phone number.");
  });
  it("telefonları normalize eder", () => {
    assert.equal(svc.normalizeTrPhone("5321234567"), "0532 123 45 67");
    assert.equal(svc.normalizeTrPhone("90 (212) 555 12 34"), "0212 555 12 34");
    assert.equal(svc.normalizeTrPhone("0090 532 123 45 67"), "0532 123 45 67");
    assert.equal(svc.normalizeTrPhone("+44 20 7946 0958"), "+442079460958");
    assert.equal(svc.normalizeTrPhone("12345"), "");
  });
});

describe("Gelen Talepler kaydı", () => {
  const input = svc.validatePublicContactInput(valid).data;
  it("yeni kayıt: kaynak iletişim formu, durum yeni", async () => {
    const store = memStore();
    const out = await new svc.PublicContactService().useStore(store).submit(input);
    assert.equal(out.isNew, true); assert.equal(out.leadId, "ornek-klinik");
    const l = store.rows["ornek-klinik"];
    assert.equal(l.status, "yeni"); assert.equal(l.source, "gelen");
    assert.equal(l.inbound, true); assert.equal(l.inboundSource, "contact");
    assert.equal(l.contactName, "Ayşe Yılmaz"); assert.equal(l.phone, "0532 123 45 67");
    assert.equal(l.inboundService, "marka-ve-icerik"); assert.equal(l.inboundMessage, "Teklif istiyorum");
    assert.equal(l.inboundHistory.length, 1);
  });
  it("aynı telefonlu kayda ekler, ekibin alanlarını ezmez", async () => {
    const store = memStore({ eski: { name: "Eski Ad", status: "gorusuldu", phone: "+90 532 123 4567", email: "ekip@ornek.com", notes: "not", inboundHistory: [{ at: "x" }] } });
    const out = await new svc.PublicContactService().useStore(store).submit(input);
    assert.equal(out.isNew, false); assert.equal(out.leadId, "eski");
    const l = store.rows.eski;
    assert.equal(l.name, "Eski Ad"); assert.equal(l.status, "gorusuldu"); assert.equal(l.email, "ekip@ornek.com"); assert.equal(l.notes, "not");
    assert.equal(l.inboundSource, "contact"); assert.equal(l.inboundHistory.length, 2);
  });
  it("aynı kimlik varsa ek alır; firma yoksa ad kullanılır", async () => {
    const store = memStore({ "ali-veli": { name: "Başka", phone: "0216 000 00 00" } });
    const only = svc.validatePublicContactInput({ name: "Ali Veli", phone: "0532 999 88 77" }).data;
    const out = await new svc.PublicContactService().useStore(store).submit(only);
    assert.match(out.leadId, /^ali-veli-[0-9a-f]{6}$/);
    assert.equal(store.rows[out.leadId].name, "Ali Veli");
  });
});

describe("İletişim formu controller", () => {
  process.env.PUBLIC_AUDIT_ORIGINS = "https://www.istanbul.marketing,https://istanbul.marketing";
  it("preflight izinli kökene CORS başlığı verir", () => {
    const c = new ctrl.PublicContactController({});
    const a = fakeRes(); c.preflight(fakeReq(), a);
    assert.equal(a.code, 204); assert.equal(a.headers["Access-Control-Allow-Origin"], "https://www.istanbul.marketing");
    const b = fakeRes(); c.preflight(fakeReq({ headers: { origin: "https://kotu.example" } }), b);
    assert.equal(b.headers["Access-Control-Allow-Origin"], undefined);
  });
  it("geçerli istekte 201 {ok:true}", async () => {
    let got; const c = new ctrl.PublicContactController({ submit: async (d) => { got = d; return { leadId: "gizli", isNew: true }; } });
    const res = fakeRes(); await c.submit(valid, fakeReq(), res);
    assert.equal(res.code, 201); assert.deepEqual(res.body, { ok: true }); assert.equal(got.phone, "0532 123 45 67");
  });
  it("bal küpünde 202 döner ve kaydetmez", async () => {
    const c = new ctrl.PublicContactController({ submit: async () => { throw new Error("çağrılmamalı"); } });
    const res = fakeRes(); await c.submit({ ...valid, hp: "x" }, fakeReq(), res);
    assert.equal(res.code, 202); assert.deepEqual(res.body, { ok: true });
  });
  it("geçersiz gövdede 400, büyük gövdede 413", async () => {
    const c = new ctrl.PublicContactController({ submit: async () => { throw new Error("çağrılmamalı"); } });
    const a = fakeRes(); await c.submit({ ...valid, phone: "" }, fakeReq(), a);
    assert.equal(a.code, 400); assert.equal(a.body.code, "phone_required");
    const b = fakeRes(); await c.submit(valid, fakeReq({ headers: { "content-length": "50000" } }), b);
    assert.equal(b.code, 413);
  });
  it("IP başına saatte 5 gönderime izin verir", async () => {
    const c = new ctrl.PublicContactController({ submit: async () => ({}) });
    const req = fakeReq({ ip: "203.0.113.88" }), codes = [];
    for (let i = 0; i < 7; i++) { const res = fakeRes(); await c.submit(valid, req, res); codes.push(res.code); }
    assert.deepEqual(codes, [201, 201, 201, 201, 201, 429, 429]);
  });
});
