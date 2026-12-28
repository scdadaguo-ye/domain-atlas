import { useEffect, useState } from "react"
import { cn } from "cn"
import type { HighlighterCore } from "shiki/core"

let highlighter: Promise<HighlighterCore> | undefined
// 高亮器按需加载，不拖慢首屏
const load = () => (highlighter ??= Promise.all([import("shiki/core"), import("shiki/engine/javascript")]).then(([core, engine]) => core.createHighlighterCore({
  themes: [import("shiki/themes/github-light.mjs"), import("shiki/themes/github-dark.mjs")],
  langs: [import("shiki/langs/yaml.mjs"), import("shiki/langs/markdown.mjs")],
  engine: engine.createJavaScriptRegexEngine(),
})))

export function Code({ text, name, className = "h-[460px]" }: { text: string; name: string; className?: string }) {
  const [painted, setPainted] = useState<{ text: string; html: string }>()
  useEffect(() => {
    let live = true
    load().then(h => live && setPainted({ text, html: h.codeToHtml(text, { lang: name.endsWith(".md") ? "markdown" : "yaml", themes: { light: "github-light", dark: "github-dark" }, defaultColor: false }) }), () => {})
    return () => { live = false }
  }, [text, name])
  const box = cn("overflow-auto p-5 font-mono text-[13px] leading-6 [&_pre]:outline-none", className)
  return painted?.text === text // 没上色之前先显示同样排版的纯文本，不会跳动；shiki 会转义内容
    ? <div className={box} dangerouslySetInnerHTML={{ __html: painted.html }} />
    : <div className={box}><pre>{text}</pre></div>
}
