// Demo data for screenshots and client demos: a fictional furniture shop with a
// knowledge base and a few realistic WhatsApp conversations, including one that
// a human agent took over. Safe to re-run: it replaces only the demo account.
//
//   npm run seed:demo
//   then sign in at http://localhost:3000 with demo@chatbridge.app / demo1234
import { PrismaClient } from "@prisma/client";
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import "dotenv/config";

const prisma = new PrismaClient();
const scrypt = promisify(scryptCb) as (p: string, s: Buffer, k: number) => Promise<Buffer>;

const DEMO_EMAIL = "demo@chatbridge.app";
const DEMO_PASSWORD = "demo1234";

// Same format as web/src/lib/auth.ts hashPassword().
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${derived.toString("hex")}`;
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

const KNOWLEDGE = [
  {
    title: "Delivery and installation",
    text: `We deliver free within Ahmedabad and Gandhinagar on orders above Rs 15,000. Smaller orders have a delivery charge of Rs 499.
Standard delivery takes 5 to 7 working days. Made-to-order sofas and beds take 3 to 4 weeks.
Our team installs beds, wardrobes and dining sets at no extra cost on the day of delivery.`,
  },
  {
    title: "Returns and warranty",
    text: `You can return any item within 10 days of delivery if it is unused and in its original packaging. We arrange pickup and refund to the original payment method within 7 working days.
All solid wood furniture has a 5-year warranty against manufacturing defects. Upholstery and fabric have a 1-year warranty.`,
  },
  {
    title: "Showroom and payment",
    text: `Our showroom is open Monday to Saturday, 10 AM to 8 PM, and Sunday 11 AM to 6 PM.
We accept UPI, all major cards and bank transfer. No-cost EMI is available on orders above Rs 25,000 with most bank credit cards.`,
  },
];

type Msg = { sender: "user" | "assistant" | "agent" | "system"; message: string; at: number; sources?: string[] };

const CONVERSATIONS: { phone: string; paused?: boolean; takenOverBy?: string; messages: Msg[] }[] = [
  {
    phone: "919824012345",
    messages: [
      { sender: "user", message: "Hi, do you deliver to Gandhinagar?", at: 42 },
      {
        sender: "assistant",
        message:
          "Hello! Yes, we deliver to Gandhinagar. Delivery is free on orders above Rs 15,000, otherwise it's Rs 499. Standard delivery takes 5 to 7 working days.",
        at: 41,
        sources: ["Delivery and installation"],
      },
      { sender: "user", message: "Great. Do you also fit the wardrobe?", at: 39 },
      {
        sender: "assistant",
        message: "Yes, our team installs wardrobes at no extra cost on the day of delivery.",
        at: 38,
        sources: ["Delivery and installation"],
      },
    ],
  },
  {
    phone: "919898076543",
    paused: true,
    takenOverBy: "Store team",
    messages: [
      { sender: "user", message: "My sofa arrived with a torn cushion cover. Order 4471.", at: 30 },
      {
        sender: "assistant",
        message:
          "I'm sorry about that. Upholstery is covered by our 1-year warranty. I'm passing this to our store team so they can arrange a replacement.",
        at: 29,
        sources: ["Returns and warranty"],
      },
      { sender: "system", message: "AI paused — Store team took over the conversation", at: 27 },
      {
        sender: "agent",
        message:
          "Hi, this is Neha from the store. Really sorry for this. We'll send a new cover and our technician can fit it tomorrow between 11 and 1. Does that work?",
        at: 25,
      },
      { sender: "user", message: "Yes that works, thank you!", at: 22 },
    ],
  },
  {
    phone: "917600011122",
    messages: [
      { sender: "user", message: "Is EMI available on the teak dining set?", at: 12 },
      {
        sender: "assistant",
        message:
          "Yes. No-cost EMI is available on orders above Rs 25,000 with most bank credit cards, and we also accept UPI and bank transfer.",
        at: 11,
        sources: ["Showroom and payment"],
      },
    ],
  },
  {
    phone: "919727055566",
    messages: [
      { sender: "user", message: "What time does the showroom close on Sunday?", at: 4 },
      {
        sender: "assistant",
        message: "On Sundays we're open from 11 AM to 6 PM. See you there!",
        at: 3,
        sources: ["Showroom and payment"],
      },
    ],
  },
];

async function main() {
  // Messages do not cascade from conversations, so remove them first; the rest cascades.
  await prisma.message.deleteMany({ where: { conversation: { user: { email: DEMO_EMAIL } } } });
  await prisma.user.deleteMany({ where: { email: DEMO_EMAIL } });
  const user = await prisma.user.create({
    data: { email: DEMO_EMAIL, name: "Sharma Furniture", passwordHash: await hashPassword(DEMO_PASSWORD) },
  });

  await prisma.botConfig.create({
    data: {
      userId: user.id,
      prompt:
        "You are the friendly WhatsApp assistant for Sharma Furniture, Ahmedabad. Answer only from the shop's documents, keep replies short and polite, and hand over to the store team for complaints or anything you are unsure about.",
    },
  });

  const docIds = new Map<string, string>();
  for (const k of KNOWLEDGE) {
    const doc = await prisma.knowledgeDocument.create({
      data: {
        userId: user.id,
        title: k.title,
        sourceType: "text",
        sourceText: k.text,
        status: "ready",
        chunkCount: k.text.split("\n").length,
      },
    });
    docIds.set(k.title, doc.id);
    // Chunks without embeddings: enough for the admin UI. Run the real ingestion
    // (upload through the Knowledge page) to get searchable embeddings.
    await prisma.knowledgeChunk.createMany({
      data: k.text.split("\n").map((content, ordinal) => ({
        documentId: doc.id,
        ordinal,
        content,
        tokenCount: Math.ceil(content.length / 4),
      })),
    });
  }

  await prisma.allowedNumber.createMany({
    data: CONVERSATIONS.map((c, i) => ({ userId: user.id, phone: c.phone, label: `Customer ${i + 1}` })),
  });

  for (const c of CONVERSATIONS) {
    const conversation = await prisma.conversation.create({
      data: {
        userId: user.id,
        phone: c.phone,
        threadId: `${c.phone}@s.whatsapp.net`,
        aiPaused: c.paused ?? false,
        takenOverBy: c.takenOverBy ?? null,
        lastActivityAt: minutesAgo(Math.min(...c.messages.map((m) => m.at))),
        createdAt: minutesAgo(Math.max(...c.messages.map((m) => m.at))),
      },
    });
    for (const m of c.messages) {
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          sender: m.sender,
          message: m.message,
          createdAt: minutesAgo(m.at),
          aiOutput: m.sources
            ? {
                classification: "interested",
                summary: "Customer question answered from the shop's documents",
                suggestedReply: m.message,
                confidence: 0.92,
                sources: m.sources.map((title) => ({
                  documentId: docIds.get(title),
                  documentTitle: title,
                  ordinal: 0,
                  similarity: 0.86,
                })),
              }
            : undefined,
        },
      });
    }
  }

  console.log(`Demo data ready. Sign in with ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
