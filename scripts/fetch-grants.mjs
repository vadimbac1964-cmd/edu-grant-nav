import fs from "node:fs/promises";
import path from "node:path";

const OUTPUT_PATH = path.resolve("data/grants.json");

const SOURCES = [
  {
    id: "gurt",
    name: "Ресурсний центр ГУРТ",
    url: "https://www.gurt.org.ua/rss/grants/",
    type: "RSS"
  },
  {
    id: "prostir",
    name: "Громадський простір",
    url: "https://www.prostir.ua/?feed=rss2&cat=7",
    type: "RSS"
  },
  {
    id: "house-of-europe",
    name: "House of Europe",
    url: "https://houseofeurope.org.ua/rss.xml",
    type: "RSS"
  }
];

function decodeEntities(str = "") {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripHtml(str = "") {
  return decodeEntities(str)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const m = block.match(re);
  return m ? m[1].trim() : "";
}

function extractLink(block) {
  const rssLink = extractTag(block, "link");
  if (rssLink) return stripHtml(rssLink);
  const atomMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
  return atomMatch ? decodeEntities(atomMatch[1]) : "";
}

function parseFeed(xml, source) {
  const items = [];
  const itemMatches = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];

  for (const rawItem of itemMatches) {
    const title = stripHtml(extractTag(rawItem, "title"));
    const url = extractLink(rawItem);
    const rawDesc =
      extractTag(rawItem, "description") ||
      extractTag(rawItem, "content:encoded") ||
      extractTag(rawItem, "summary");
    const summary = stripHtml(rawDesc).slice(0, 320);
    const pubDate =
      stripHtml(extractTag(rawItem, "pubDate")) ||
      stripHtml(extractTag(rawItem, "updated")) ||
      "";

    if (!title || !url) continue;

    items.push({
      title,
      url,
      summary,
      pubDate,
      source
    });
  }

  return items;
}

function extractDeadline(text) {
  // YYYY-MM-DD
  const iso = text.match(/\b(202[6-9]-\d{2}-\d{2})\b/);
  if (iso) return iso[1];

  // DD.MM.YYYY
  const ua = text.match(/\b(\d{2})\.(\d{2})\.(202[6-9])\b/);
  if (ua) return `${ua[3]}-${ua[2]}-${ua[1]}`;

  return "";
}

function classifyGrant(raw) {
  const fullText = `${raw.title} ${raw.summary}`.toLowerCase();

  // Institutions
  const institutions = [];
  if (/здо|дошкільн|дитсадок|садочк|дошкільн/.test(fullText)) institutions.push("ЗДО");
  if (/ззсо|школ|гімназ|ліце|учнів|педагог|освіт/.test(fullText)) institutions.push("ЗЗСО");
  if (/пто|профтех|професійн.*освіт|майстерн|коледж/.test(fullText)) institutions.push("ПТО");
  if (/фахов.*передвищ|коледж|технікум/.test(fullText)) institutions.push("Фахова передвища");

  if (institutions.length === 0) {
    institutions.push("ЗЗСО");
  }

  // Higher ed / R&D / commercial filter
  const isHigherEdOrCommercial =
    /університет|зво |вищої школи|аспірант|докторант|дисертац|науково-дослід|ндр |horizon europe|marie skłodowska|постдок|стипендія для студентів магістратури|комерційн.*пропозиц|франшиз|b2b продаж/.test(
      fullText
    ) && !/ззсо|здо|пто|профтех|школ/.test(fullText);

  let hideReason = "";
  if (isHigherEdOrCommercial) {
    hideReason = /комерц|франшиз|b2b/.test(fullText)
      ? "Комерційна пропозиція"
      : "Вища школа / НДР";
  }

  // Format
  const isHard = /обладнан|ремонт|укритт|будівниц|інфраструктур|реконструкц|генератор|сонячн|транспорт|техніку/.test(
    fullText
  );
  const isSoft = /тренінг|навчання|воркшоп|курс|методич|підтримк|психоемоц|мобільн|стажуван|обмін|форум/.test(
    fullText
  );
  let format = "змішаний";
  if (isHard && !isSoft) format = "жорсткий";
  else if (isSoft && !isHard) format = "м’який";

  // NGO requirement
  let ngoRequirement = "не вимагається";
  if (/обов['’]язков.*(го |нго|громадськ|бо )|(го |нго|громадськ).*обов['’]язков/.test(fullText)) {
    ngoRequirement = "обов’язково";
  } else if (/го |нго|громадськ.*організац|благодійн.*фонд|партнерств/.test(fullText)) {
    ngoRequirement = "бажано";
  }

  // Cofinancing
  let cofinancing = "ні";
  if (/обов['’]язков.*співфінансув|співфінансув.*обов['’]язков|власн.*внесок.*\d+%/.test(fullText)) {
    cofinancing = "обов’язково";
  } else if (/співфінансув|власн.*внесок/.test(fullText)) {
    cofinancing = "бажано";
  }

  // English
  const requiresEnglish = /english|англійськ|in english|anglo/.test(fullText);

  // Deadline & status
  const deadline = extractDeadline(fullText);
  let status = "open";
  if (deadline) {
    const diffDays = Math.ceil((new Date(deadline + "T00:00:00").getTime() - Date.now()) / 86400000);
    if (diffDays < 0) status = "closed";
    else if (diffDays <= 30) status = "soon";
  }

  const requiresInfra = [];
  if (/укритт/.test(fullText)) requiresInfra.push("укриття");
  if (/інклюз|доступн|безбар/.test(fullText)) requiresInfra.push("доступність");
  if (/проектно-кошторис|документац|дозвіл/.test(fullText)) requiresInfra.push("документація");
  if (/ноутбук|інтернет|обладнан|техніч/.test(fullText)) requiresInfra.push("техніка");

  const slug = raw.url
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9а-яіїєґ]+/gi, "-")
    .toLowerCase()
    .slice(0, 48);

  return {
    id: `${raw.source.id}-${slug}`,
    title: raw.title,
    donor: raw.source.name,
    sourceType: raw.source.type,
    sourceId: raw.source.id,
    url: raw.url,
    deadline,
    status,
    publishedAt: raw.pubDate || new Date().toISOString(),
    isHigherEdOrCommercial,
    hideReason,
    institutions,
    format,
    ngoRequirement,
    cofinancing,
    minReach: 0,
    minExperience: 0,
    requiresInfra,
    recommendedPartners: institutions.includes("ПТО") ? ["бізнес", "громада"] : ["громада"],
    requiresEnglish,
    durationHint: /12[–-]24|2 роки/.test(fullText)
      ? "12–24 міс"
      : /6[–-]12|рік|12 міс/.test(fullText)
      ? "6–12 міс"
      : /3[–-]6/.test(fullText)
      ? "3–6 міс"
      : "",
    summary: raw.summary || "Оголошення грантового конкурсу. Детальні умови дивіться на першоджерелі."
  };
}

async function fetchSource(source) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(source.url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "EduGrantNavBot/1.0 (+https://github.com/)"
      }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const xml = await res.text();
    const items = parseFeed(xml, source);
    return {
      source: { ...source, ok: true, count: items.length, error: null },
      items
    };
  } catch (err) {
    return {
      source: { ...source, ok: false, count: 0, error: String(err.message || err) },
      items: []
    };
  } finally {
    clearTimeout(timer);
  }
}

async function readPrevious() {
  try {
    const raw = await fs.readFile(OUTPUT_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.grants) ? parsed.grants : [];
  } catch {
    return [];
  }
}

async function main() {
  const previousGrants = await readPrevious();
  const results = await Promise.all(SOURCES.map(fetchSource));

  const freshGrants = [];
  const failedSourceIds = new Set();

  for (const res of results) {
    if (res.source.ok) {
      for (const item of res.items) {
        freshGrants.push(classifyGrant(item));
      }
    } else {
      failedSourceIds.add(res.source.id);
      console.warn(`[WARN] ${res.source.name} (${res.source.url}): ${res.source.error}`);
    }
  }

  // Retain previous valid grants for any temporarily unavailable source
  const retainedGrants = previousGrants.filter((g) => failedSourceIds.has(g.sourceId));

  // Deduplicate by URL
  const byUrl = new Map();
  for (const g of [...freshGrants, ...retainedGrants]) {
    if (!byUrl.has(g.url)) {
      byUrl.set(g.url, g);
    }
  }

  const combined = Array.from(byUrl.values()).slice(0, 200);

  const payload = {
    updatedAt: new Date().toISOString(),
    totalCount: combined.length,
    sources: results.map((r) => r.source),
    grants: combined
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2), "utf-8");
  console.log(
    `[OK] Збережено ${combined.length} конкурсів у ${OUTPUT_PATH} (нових: ${freshGrants.length}, збережено з попередніх: ${retainedGrants.length})`
  );
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
