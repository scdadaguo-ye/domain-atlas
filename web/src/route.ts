import { useSyncExternalStore } from "react"

// 地址就是状态：#/ 首页，#/项目/图 详情，#/项目/图/open 全屏看图；?v= 版本，?c= 概念
export type Route = { key?: string; open: boolean; version?: number; concept?: string }

const subscribe = (done: () => void) => {
  addEventListener("hashchange", done)
  return () => removeEventListener("hashchange", done)
}
const decode = (part: string) => { try { return decodeURIComponent(part) } catch { return part } }

function parse(hash: string): Route {
  const [path, query] = hash.replace(/^#\/?/, "").split("?")
  const [project, id, view] = path.split("/").map(decode)
  const params = new URLSearchParams(query)
  return { key: project && id ? `${project}/${id}` : undefined, open: view === "open", version: Number(params.get("v")) || undefined, concept: params.get("c") ?? undefined }
}
export const useRoute = () => parse(useSyncExternalStore(subscribe, () => location.hash))

export function href({ key, open, version, concept }: Partial<Route>) {
  if (!key) return "#/"
  const params = new URLSearchParams()
  if (version) params.set("v", String(version))
  if (concept) params.set("c", concept)
  return `#/${key.split("/").map(encodeURIComponent).join("/")}${open ? "/open" : ""}${params.size ? `?${params}` : ""}`
}
export const go = (route: Partial<Route>) => { location.hash = href(route) }
