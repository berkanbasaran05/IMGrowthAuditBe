import { Injectable } from "@nestjs/common";
import crypto from "node:crypto";
import { getAll, getOne, put } from "../growth/lib/redis.js";
import { domainOf, slug } from "../audit/public-audit.service.js";
import { normalizeWebsite } from "../audit/safe-fetch.js";

// Sitedeki iletişim formu (herkese açık). Talep "Gelen Talepler"e (leads, inbound: true, inboundSource: "contact")
// düşer; aynı telefon ya da alan adındaki firma kaydı varsa ona eklenir, ekibin girdiği alanların üzerine yazılmaz.
// Bildirim (Telegram/e-posta) GÖNDERİLMEZ — kullanıcı kararı; ekip talepleri panelden izler.

export type Locale = "tr" | "en";
export const CONTACT_SERVICES = ["musteri-kazanim-sistemi", "dijital-satis-altyapisi", "otomasyon-ve-ozel-yazilim", "marka-ve-icerik", "marka-partnerligi", "buyume-teshisi", "diger"] as const;
export interface PublicContactInput {
  name: string; phone: string; email: string; company: string; website: string; service: string; message: string; page: string; locale: Locale;
}
export interface ContactValidation { ok: boolean; spam?: boolean; data?: PublicContactInput; code?: string; locale: Locale }

const MESSAGES: Record<string, Record<Locale, string>> = {
  name_required: { tr: "Adınızı girin (en az 2 karakter).", en: "Please enter your name (at least 2 characters)." },
  phone_required: { tr: "Telefon numaranızı girin.", en: "Please enter your phone number." },
  invalid_phone: { tr: "Telefon numarası geçersiz.", en: "The phone number is invalid." },
  invalid_email: { tr: "E-posta adresi geçersiz.", en: "The email address is invalid." },
  invalid_url: { tr: "Geçerli bir web sitesi adresi girin.", en: "Please enter a valid website address." },
  invalid_service: { tr: "Geçersiz hizmet seçimi.", en: "Invalid service selection." },
  message_too_long: { tr: "Mesaj en fazla 2000 karakter olabilir.", en: "The message can be at most 2000 characters." },
  rate_limited: { tr: "Çok fazla istek. Lütfen daha sonra tekrar deneyin.", en: "Too many requests. Please try again later." },
  spam: { tr: "İstek reddedildi.", en: "Request rejected." },
};
export const contactMessage = (code: string, locale: Locale) => MESSAGES[code]?.[locale] ?? MESSAGES.spam[locale];

const s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]+\.[a-z]{2,}$/i;

// Türkiye numaraları "0532 123 45 67" biçimine çevrilir (+90/90/0 önekleri kabul edilir);
// başka ülke numaraları yalnız "+" ile başlıyorsa "+<rakamlar>" olarak kabul edilir. Geçersizse "".
export function normalizeTrPhone(raw: unknown): string {
  const v = String(raw ?? "").trim();
  if (!/^\+?[0-9 ().-]{7,25}$/.test(v)) return "";
  let d = v.replace(/\D/g, "");
  const intl = v.startsWith("+") || v.startsWith("00");
  if (v.startsWith("00")) d = d.slice(2);
  if (d.startsWith("90") && d.length === 12) d = d.slice(2);
  else if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  else if (intl && !d.startsWith("90")) return d.length >= 8 && d.length <= 15 ? `+${d}` : "";
  if (d.length !== 10 || !/^[2-58]/.test(d)) return "";
  return `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}`;
}
const phoneKey = (p: unknown) => { const d = String(p ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };

// Gövdeyi doğrular ve temizler (saf fonksiyon). Bal küpü (hp) doluysa spam: true döner; çağıran sessizce kabul eder.
export function validatePublicContactInput(body: any): ContactValidation {
  const b = body && typeof body === "object" ? body : {};
  const locale: Locale = b.locale === "en" ? "en" : "tr";
  const fail = (code: string): ContactValidation => ({ ok: false, code, locale });
  if (s(b.hp, 200)) return { ok: false, spam: true, code: "spam", locale };
  const name = s(b.name, 101);
  if (name.length < 2 || name.length > 100) return fail("name_required");
  if (!s(b.phone, 30)) return fail("phone_required");
  const phone = normalizeTrPhone(s(b.phone, 30));
  if (!phone) return fail("invalid_phone");
  const email = s(b.email, 120).toLowerCase();
  if (email && !EMAIL.test(email)) return fail("invalid_email");
  const rawSite = s(b.website, 300);
  const site = rawSite ? normalizeWebsite(rawSite) : null;
  if (rawSite && !site) return fail("invalid_url");
  const service = s(b.service, 60);
  if (service && !(CONTACT_SERVICES as readonly string[]).includes(service)) return fail("invalid_service");
  const message = String(b.message ?? "").replace(/\r/g, "").trim();
  if (message.length > 2000) return fail("message_too_long");
  const page = s(b.page, 200);
  return {
    ok: true, locale,
    data: { name, phone, email, company: s(b.company, 120), website: site ? site.toString() : "", service, message, page: page.startsWith("/") ? page : "", locale },
  };
}

// Var olan kayda ekler ya da yenisini kurar; dolu alanların üzerine yazmaz (mergeInbound ile aynı kural).
export function mergeContact(cur: Record<string, any> | null, input: PublicContactInput, now = new Date()) {
  const at = now.toISOString();
  const entry = { at, source: "contact", name: input.name, email: input.email || null, phone: input.phone, service: input.service || null, page: input.page || null, message: input.message || null };
  const base = cur ?? { status: "yeni", source: "gelen", foundAt: at.slice(0, 10) };
  const fill = (k: string, v: string) => (base[k] ? base[k] : v || undefined);
  const next: Record<string, any> = {
    ...base,
    name: base.name || input.company || input.name,
    website: fill("website", input.website), email: fill("email", input.email), phone: fill("phone", input.phone), contactName: fill("contactName", input.name),
    inbound: true, inboundSource: "contact", inboundAt: at, inboundMessage: input.message || null, inboundLocale: input.locale,
    inboundService: input.service || null, inboundPage: input.page || null,
    inboundHistory: [...(Array.isArray(base.inboundHistory) ? base.inboundHistory : []), entry].slice(-20),
  };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  return next;
}

export interface LeadStore { getAll(key: string): Promise<any[]>; getOne(key: string, id: string): Promise<any>; put(key: string, id: string, obj: any): Promise<void> }
const defaultStore: LeadStore = { getAll, getOne, put };

@Injectable()
export class PublicContactService {
  private store: LeadStore = defaultStore;
  useStore(store: LeadStore) { this.store = store; return this; } // testler için

  // Eşleşme: aynı telefon (son 10 rakam) ya da verilen web sitesinin alan adı.
  async findLead(input: PublicContactInput): Promise<{ id: string; lead: Record<string, any> } | null> {
    const leads = await this.store.getAll("leads");
    const pk = phoneKey(input.phone), domain = input.website ? domainOf(input.website) : "";
    const hit = leads.find((l: any) => (pk && phoneKey(l.phone) === pk) || (domain && domainOf(l.website) === domain));
    if (!hit) return null;
    const { id, ...lead } = hit;
    return { id, lead };
  }

  async submit(input: PublicContactInput) {
    const existing = await this.findLead(input);
    let leadId = existing?.id;
    if (!leadId) {
      leadId = slug(input.company || (input.website ? domainOf(input.website).replace(/\./g, "-") : "") || input.name) || "iletisim";
      if (await this.store.getOne("leads", leadId)) leadId = `${leadId.slice(0, 100)}-${crypto.randomBytes(3).toString("hex")}`;
    }
    await this.store.put("leads", leadId, mergeContact(existing?.lead ?? null, input));
    return { leadId, isNew: !existing };
  }
}
