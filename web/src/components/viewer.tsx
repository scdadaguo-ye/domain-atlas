import { useEffect, useRef, useState } from "react"
import { cn } from "cn"
import { X } from "lucide-react"
import { motion, useIsPresent } from "motion/react"
import { MORPH, Preview } from "@/components/preview"
import { Button } from "@/components/ui/button"
import { type Diagram, fileOf, keyOf, versionOf } from "@/data"
import { go } from "@/route"
import { t } from "@/text"

export function Viewer({ diagram, version, concept }: { diagram: Diagram; version?: number; concept?: string }) {
  const key = keyOf(diagram), { shown } = versionOf(diagram, version)
  const [landed, setLanded] = useState(false), [ready, setReady] = useState(false), present = useIsPresent()
  const [width, height] = shown.size
  const closer = useRef<HTMLButtonElement>(null)
  const close = () => go({ key, version })
  useEffect(() => { const timer = setTimeout(() => setLanded(true), MORPH.duration * 1000 + 100); return () => clearTimeout(timer) }, [])
  useEffect(() => {
    closer.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) go({ key, version }) }
    addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => { removeEventListener("keydown", onKey); document.body.style.overflow = "" }
  }, [key, version])
  return (
    <div role="dialog" aria-modal="true" aria-label={shown.name} className="fixed inset-0 z-40 flex flex-col">
      <motion.div className="absolute inset-0 -z-10 bg-background" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
      <motion.header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 sm:px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
        <span className="font-semibold">{shown.name}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">{diagram.project} · {t("版本", "version")} {shown.version}</span>
        <Button ref={closer} variant="outline" className="ml-auto" onClick={close}><X />{t("关闭", "Close")}</Button>
      </motion.header>
      {/* 预览图摆在图页面打开后图所在的位置，淡入时才接得上。数字要和 src/page 一致：
          右边面板 432，四周留 16，最多放大到 1.3 倍，窗口窄于 821 时图只占上半边 */}
      <Preview
        diagram={diagram}
        version={shown.version}
        radius={0}
        className="flex-1 bg-[#f6f5f4]"
        image="inset-0 right-(--panel) bottom-(--below) m-auto w-[min(var(--most),100%-var(--panel)-32px,(100dvh-56px-var(--below)-32px)*var(--ratio))] [--below:0px] [--panel:432px] max-[820px]:[--below:calc((100dvh-56px)/2)] max-[820px]:[--panel:0px]"
        imageStyle={{ "--ratio": width / height, "--most": `${width * 1.3}px` } as React.CSSProperties}
      >
        {/* 图是别处生成的网页，关进沙箱；等它画好再淡入，之前一直是预览图，不闪白。
            放大动画没落定时 Chrome 不给它排版，图页面量不到文字，所以落定了才加载 */}
        {landed && <iframe
          title={shown.name}
          sandbox="allow-scripts"
          src={`${fileOf(diagram, shown.version, "index.html")}#${encodeURIComponent(diagram.model)}${concept ? `/${encodeURIComponent(concept)}` : ""}`}
          onLoad={() => setTimeout(() => setReady(true), 100)}
          className={cn("absolute inset-0 size-full transition-opacity duration-200", !(ready && present) && "opacity-0")} // 关闭时先换回预览图，再缩回卡片
        />}
      </Preview>
    </div>
  )
}
