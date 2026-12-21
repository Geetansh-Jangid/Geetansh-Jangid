import fs from "node:fs";
import path from "node:path";

export interface PortfolioLink {
  label: string;
  url: string;
  external: boolean;
}

export interface PortfolioEntry {
  title: string;
  meta: string;
  status?: string;
  statusClass?: string;
  summary: string;
  titleHref?: string;
  links: PortfolioLink[];
  moreInfo: string[];
}

export interface PortfolioSkill {
  key: string;
  name: string;
  description: string;
  tags: string;
}

type RecordData = Record<string, string | string[]>;

const DATA_DIR = path.join(process.cwd(), "content", "portfolio");

const KNOWN_KEYS = new Set([
  "title", "role", "timeline", "summary", "links",
  "institution", "location", "details",
  "meta", "status", "month", "description",
  "type", "value", "label", "icon",
  "name", "target", "tags", "more_info",
  "source", "tagline",
]);

const PRODUCT_LINK_LABELS = new Set([
  "website", "live", "demo", "product", "app", "site", "preview", "web",
]);

function parseDataFile(text: string): RecordData {
  const record: RecordData = {};
  const lines = text.split("\n");
  let activeListKey: string | null = null;

  for (const lineRaw of lines) {
    const isIndented = /^\s+/.test(lineRaw);
    const line = lineRaw.trim();
    if (!line) continue;

    if (line.startsWith("- ")) {
      if (activeListKey && Array.isArray(record[activeListKey])) {
        record[activeListKey].push(line.slice(2).trim());
      }
      continue;
    }

    if (isIndented && activeListKey && Array.isArray(record[activeListKey])) {
      record[activeListKey].push(line);
      continue;
    }

    const firstColonIndex = line.indexOf(":");
    const potentialKey =
      firstColonIndex !== -1
        ? line.slice(0, firstColonIndex).trim().toLowerCase()
        : null;
    const isNewKey = potentialKey ? KNOWN_KEYS.has(potentialKey) : false;

    if (activeListKey && !isNewKey && Array.isArray(record[activeListKey])) {
      record[activeListKey].push(line);
      continue;
    }

    if (firstColonIndex === -1) continue;

    const key = line.slice(0, firstColonIndex).trim();
    const value = line.slice(firstColonIndex + 1).trim();

    if (value) {
      record[key] = value;
      activeListKey = null;
    } else {
      record[key] = [];
      activeListKey = key;
    }
  }

  return record;
}

function asArray(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value.filter(Boolean);
  return value ? [value] : [];
}

function asString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.filter(Boolean).join(" ");
  return value ?? "";
}

function lowercase(value: string | string[] | undefined): string {
  return asString(value).toLowerCase();
}

function isSafeUrl(href: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(href);
}

function hasRequiredKeys(record: RecordData, keys: string[]): boolean {
  return keys.every((key) => key in record);
}

function parseTimelineYear(timeline: string | string[] | undefined): number {
  const match = asString(timeline).match(/(\d{4})\s*-\s*(\d{2,4})/);
  if (!match) return 0;
  let endYear = parseInt(match[2], 10);
  if (endYear < 100) endYear += 2000;
  return endYear;
}

function parseMetaYear(meta: string | string[] | undefined): number {
  const match = asString(meta).match(/(\d{4})/);
  return match ? parseInt(match[1], 10) : 0;
}

function parseLinks(rawLinks: string | string[] | undefined, excludeUrl = ""): PortfolioLink[] {
  let entries = asArray(rawLinks)
    .map((entry) => {
      const sep = entry.indexOf(":");
      if (sep === -1) return null;
      const label = entry.slice(0, sep).trim();
      const url = entry.slice(sep + 1).trim();
      if (!label || !isSafeUrl(url)) return null;
      return {
        label: label.toLowerCase(),
        url,
        external: /^https?:\/\//i.test(url),
      };
    })
    .filter((item): item is PortfolioLink => item !== null);

  if (excludeUrl) {
    const remaining = entries.filter((entry) => entry.url !== excludeUrl);
    if (remaining.length > 0) entries = remaining;
  }

  return entries;
}

function productHref(rawLinks: string | string[] | undefined): string {
  const entries = asArray(rawLinks);
  for (const entry of entries) {
    const sep = entry.indexOf(":");
    if (sep === -1) continue;
    const label = entry.slice(0, sep).trim().toLowerCase();
    const url = entry.slice(sep + 1).trim();
    if (PRODUCT_LINK_LABELS.has(label) && isSafeUrl(url)) {
      return url;
    }
  }
  return "";
}

function getStatusClass(status: string): string {
  const value = status.toLowerCase();
  if (value.includes("progress")) return "status-progress";
  if (value.includes("done") || value.includes("complete")) return "status-done";
  if (value.includes("not started") || value.includes("pending")) return "status-pending";
  return "";
}

function readSection(section: string, requiredKeys: string[]): Array<RecordData & { _key: string }> {
  const sectionDir = path.join(DATA_DIR, section);
  if (!fs.existsSync(sectionDir)) return [];

  const files = fs
    .readdirSync(sectionDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".txt") && e.name !== "template.txt")
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const records: Array<RecordData & { _key: string }> = [];
  for (const file of files) {
    const raw = fs.readFileSync(path.join(sectionDir, file), "utf8");
    const record = parseDataFile(raw);
    if (hasRequiredKeys(record, requiredKeys)) {
      records.push({ ...record, _key: file.replace(/\.txt$/, "").toLowerCase() });
    }
  }
  return records;
}

function mapWork(records: Array<RecordData & { _key: string }>, withRole = false): PortfolioEntry[] {
  return [...records]
    .sort((a, b) => parseTimelineYear(b.timeline) - parseTimelineYear(a.timeline))
    .map((item) => {
      const titleHref = productHref(item.links);
      const meta = (withRole ? [lowercase(item.role), lowercase(item.timeline)] : [lowercase(item.timeline)])
        .filter(Boolean)
        .join(" · ");
      return {
        title: asString(item.title),
        meta,
        summary: asString(item.summary),
        titleHref: titleHref || undefined,
        links: parseLinks(item.links, titleHref),
        moreInfo: asArray(item.more_info),
      };
    });
}

export function loadPortfolioData() {
  const skills: PortfolioSkill[] = readSection("skills", ["name", "target", "meta", "description", "tags"]).map(
    (record) => ({
      key: record._key,
      name: lowercase(record.name),
      description: asString(record.description),
      tags: asArray(record.tags).join(" · "),
    })
  );

  const work = mapWork(readSection("work", ["title", "role", "timeline", "summary"]));
  const experience = mapWork(readSection("experience", ["title", "role", "timeline", "summary"]), true);

  const goals: PortfolioEntry[] = readSection("goals", ["title", "status", "month", "description"]).map((item) => {
    const status = lowercase(item.status);
    return {
      title: asString(item.title),
      meta: lowercase(item.month),
      status: status || undefined,
      statusClass: status ? getStatusClass(status) : undefined,
      summary: asString(item.description),
      links: [],
      moreInfo: asArray(item.more_info),
    };
  });

  const education: PortfolioEntry[] = [...readSection("education", ["institution", "location", "timeline", "details"])]
    .sort((a, b) => parseTimelineYear(b.timeline) - parseTimelineYear(a.timeline))
    .map((item) => ({
      title: asString(item.institution),
      meta: [lowercase(item.location), lowercase(item.timeline)].filter(Boolean).join(" · "),
      summary: asString(item.details),
      links: parseLinks(item.links),
      moreInfo: asArray(item.more_info),
    }));

  const achievements: PortfolioEntry[] = [...readSection("achievements", ["title", "meta", "description"])]
    .sort((a, b) => parseMetaYear(b.meta) - parseMetaYear(a.meta))
    .map((item) => ({
      title: asString(item.title),
      meta: lowercase(item.meta),
      summary: asString(item.description),
      links: parseLinks(item.links),
      moreInfo: asArray(item.more_info),
    }));

  return { skills, work, experience, goals, education, achievements };
}
