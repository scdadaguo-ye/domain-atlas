import { useEffect, useState } from "react"
import { cn } from "cn"
import { Check, Copy, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { t } from "@/text"

type State = "idle" | "done" | "failed"
const ICONS = { idle: Copy, done: Check, failed: X }

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<State>("idle")
  useEffect(() => {
    if (state === "idle") return
    const timer = setTimeout(() => setState("idle"), 1600)
    return () => clearTimeout(timer)
  }, [state])
  const copy = () => navigator.clipboard.writeText(text).then(() => setState("done"), () => setState("failed"))
  return (
    <Button variant="ghost" size="icon" onClick={copy} aria-label={label}>
      <span className="relative size-4">
        {(Object.keys(ICONS) as State[]).map(s => { // 三个图标叠在一起，切换时带一点模糊，看着是一个变成另一个
          const Icon = ICONS[s]
          return <Icon key={s} className={cn("absolute inset-0 transition-[opacity,scale,filter] duration-200 ease-out-strong motion-reduce:scale-100", state !== s && "scale-50 opacity-0 blur-[2px]")} />
        })}
      </span>
      <span role="status" className="sr-only">{state === "done" ? t("已复制", "Copied") : state === "failed" ? t("复制失败", "Copy failed") : ""}</span>
    </Button>
  )
}
