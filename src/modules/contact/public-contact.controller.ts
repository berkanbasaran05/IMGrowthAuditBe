import { Body, Controller, Options, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { log } from "../../infrastructure/http/http-hardening.js";
import { clientIp, rateLimited } from "../../infrastructure/http/rate-limit.js";
import { applyCors } from "../audit/public-audit.controller.js";
import { contactMessage, PublicContactService, validatePublicContactInput } from "./public-contact.service.js";

// Sitedeki iletişim formu — herkese açık uç (oturum gerekmez). CORS, ücretsiz analiz formuyla aynı
// PUBLIC_AUDIT_ORIGINS listesidir. Yol iki parçalı; GrowthController'daki "api/:endpoint" ile çakışmaz.

const MAX_BODY = 8_192;
const LIMIT = 5, WINDOW = 3_600_000; // IP başına saatte 5 gönderim

@Controller("api/public/contact")
export class PublicContactController {
  constructor(private readonly service: PublicContactService) {}

  @Options()
  preflight(@Req() req: Request, @Res() res: Response) { applyCors(req, res); return res.status(204).end(); }

  @Post()
  async submit(@Body() body: any, @Req() req: Request, @Res() res: Response) {
    applyCors(req, res);
    if (Number(req.headers["content-length"] || 0) > MAX_BODY) return res.status(413).json({ error: "İstek çok büyük", code: "too_large" });
    const parsed = validatePublicContactInput(body);
    if (parsed.spam) return res.status(202).json({ ok: true }); // bal küpü: sessizce kabul et, kaydetme
    if (rateLimited(`public-contact:${clientIp(req)}`, LIMIT, WINDOW)) return res.status(429).json({ error: contactMessage("rate_limited", parsed.locale), code: "rate_limited" });
    if (!parsed.ok) return res.status(400).json({ error: contactMessage(parsed.code!, parsed.locale), code: parsed.code });
    try {
      await this.service.submit(parsed.data!);
      return res.status(201).json({ ok: true });
    } catch (error: any) {
      log("error", "public_contact_submit", { error: error?.message });
      return res.status(503).json({ error: parsed.data!.locale === "en" ? "Service temporarily unavailable." : "Hizmet geçici olarak kullanılamıyor.", code: "unavailable" });
    }
  }
}
