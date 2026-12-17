import { describe, expect, it } from "vitest";
import { parseDocumentEvent, signWebhook, verifyWebhookSignature } from "../webhook";

const secret = "whsec_0123456789abcdef0123456789abcdef0123456789abcdef";
const body = '{"id":"01J","event":"document.accepted","data":{"id":"01HDOC"}}';
const now = 1_800_000_000;

describe("verifyWebhookSignature", () => {
  it("acepta una firma válida y reciente", () => {
    const header = `t=${now},v1=${signWebhook(secret, body, now)}`;
    expect(verifyWebhookSignature(secret, header, body, now + 10)).toBe(true);
  });

  it("acepta si alguna de varias firmas v1 coincide (rotación de secreto)", () => {
    const header = `t=${now},v1=${"0".repeat(64)},v1=${signWebhook(secret, body, now)}`;
    expect(verifyWebhookSignature(secret, header, body, now)).toBe(true);
  });

  it("rechaza un cuerpo alterado", () => {
    const header = `t=${now},v1=${signWebhook(secret, body, now)}`;
    expect(verifyWebhookSignature(secret, header, body.replace("accepted", "voided"), now)).toBe(false);
  });

  it("rechaza otro secreto", () => {
    const header = `t=${now},v1=${signWebhook("otro", body, now)}`;
    expect(verifyWebhookSignature(secret, header, body, now)).toBe(false);
  });

  it("rechaza firmas de más de 5 minutos, hacia atrás o hacia adelante", () => {
    const header = `t=${now},v1=${signWebhook(secret, body, now)}`;
    expect(verifyWebhookSignature(secret, header, body, now + 301)).toBe(false);
    expect(verifyWebhookSignature(secret, header, body, now - 301)).toBe(false);
    expect(verifyWebhookSignature(secret, header, body, now + 300)).toBe(true);
  });

  it("rechaza cabeceras vacías o mal formadas", () => {
    expect(verifyWebhookSignature(secret, null, body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, "", body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, `v1=${signWebhook(secret, body, now)}`, body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, `t=${now}`, body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, `t=abc,v1=xyz`, body, now)).toBe(false);
  });
});

describe("parseDocumentEvent", () => {
  it("extrae el evento y el id del comprobante", () => {
    expect(parseDocumentEvent(body)).toEqual({ event: "document.accepted", facId: "01HDOC" });
  });

  it("ignora eventos que no son de comprobantes y cuerpos inválidos", () => {
    expect(parseDocumentEvent('{"event":"api.notice","data":{"id":"x"}}')).toBeNull();
    expect(parseDocumentEvent('{"event":"document.accepted","data":{}}')).toBeNull();
    expect(parseDocumentEvent("no es json")).toBeNull();
  });
});
