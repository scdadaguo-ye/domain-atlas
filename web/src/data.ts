import { t } from "@/text"

export type Version = { version: number; name: string; intro: string; author: string; note?: string; time: string; size: [width: number, height: number]; stats: { label: string; value: number }[] }
export type Concept = { key: string; name: string; kind: "box" | "enum" | "term"; about: string; avoid: string[] }
export type Diagram = { project: string; id: string; model: string; concepts: Concept[]; versions: Version[] }

export const KIND = { box: t("类", "Class"), enum: t("枚举", "Enum"), term: t("词条", "Term") }
export const SOURCES = ["model.yaml", "GLOSSARY.md", "layout.yaml"] as const
export type Source = (typeof SOURCES)[number]
export const ABOUT: Record<Source, string> = {
  "model.yaml": t("类、字段、约束、关系", "Classes, fields, rules, relations"),
  "GLOSSARY.md": t("定义、禁用叫法、枚举释义", "Definitions, names to avoid, enum values"),
  "layout.yaml": t("每个框的位置", "Position of each box"),
}

export const keyOf = (d: Diagram) => `${d.project}/${d.id}`
export const fileOf = (d: Diagram, version: number, name: string) => `data/${keyOf(d).split("/").map(encodeURIComponent).join("/")}/${version}/${name}`
/** 正在看哪一版；pinned 只在看旧版本时有值 */
export function versionOf(d: Diagram, version?: number) {
  const [latest] = d.versions, shown = d.versions.find(v => v.version === version) ?? latest
  return { latest, shown, pinned: shown === latest ? undefined : shown.version }
}
export const dateOf = (time: string) => new Date(time).toLocaleString("sv-SE").slice(0, 16)

const get = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res
}
export const loadDiagrams = async (): Promise<Diagram[]> => (await get("data/index.json")).json()

const files = new Map<string, Promise<string>>()
export function loadFile(url: string) {
  if (!files.has(url)) files.set(url, get(url).then(res => res.text()).catch(e => { files.delete(url); throw e })) // 失败的不留着，才能重试
  return files.get(url)!
}
