// Sends a list's link to a named contact through MailGateway (C:\FxM\Dev\MailGateway), the
// owner's email-and-text gateway on the HP. JoeSchedule reaches its internal API over the private
// mailgateway-api Docker network, with its own token. The token stays on this server, and the page
// only ever sees contact names: MailGateway alone knows their addresses. For now a "text"
// arrives as an email, since the carriers closed their email-to-text gateways.
export class MailUnavailableError extends Error {}

export type Message = { id: string; to: string; subject: string; text: string; link: string };

export type MailGateway = {
  available: boolean;
  contacts(): Promise<string[]>;
  send(message: Message): Promise<void>;
};

export function mailGateway(url: string, token: string): MailGateway {
  async function call(path: string, body?: object) {
    let response: Response;
    try {
      response = await fetch(new URL(path, url), {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw new MailUnavailableError(`MailGateway isn't answering: ${(err as Error).message}`);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new MailUnavailableError(`MailGateway said ${response.status}: ${data.detail ?? ""}`);
    return data;
  }
  return {
    available: true,
    async contacts() {
      const { contacts } = await call("v1/contacts");
      return Array.isArray(contacts) ? contacts.filter((name): name is string => typeof name === "string") : [];
    },
    async send({ id, to, subject, text, link }) {
      // The id makes a retry safe: MailGateway sends a job id once.
      await call("v1/jobs", { cmd: "sms", id, args: { to, subject, text, link } });
    },
  };
}

export const noMailGateway: MailGateway = {
  available: false,
  contacts: async () => [],
  send: async () => {
    throw new MailUnavailableError("Sending isn't set up on this server");
  },
};

const { MAILGATEWAY_URL, MAILGATEWAY_TOKEN } = process.env;
export const defaultMailGateway = MAILGATEWAY_URL && MAILGATEWAY_TOKEN
  ? mailGateway(MAILGATEWAY_URL.endsWith("/") ? MAILGATEWAY_URL : `${MAILGATEWAY_URL}/`, MAILGATEWAY_TOKEN)
  : noMailGateway;

// Where people open the app, for links in messages. The server can't see Nginx's prefix itself.
export const PUBLIC_URL = process.env.PUBLIC_URL || "https://192.168.1.45/joeschedule/";
