import { useEffect, useRef } from "react"

// 首页标题后面的图纸点阵，指针附近的点变亮
export function Backdrop() {
  const lit = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = lit.current
      if (!el) return
      const box = el.getBoundingClientRect()
      el.style.setProperty("--x", `${e.clientX - box.left}px`)
      el.style.setProperty("--y", `${e.clientY - box.top}px`)
      el.style.opacity = "1"
    }
    addEventListener("pointermove", onMove, { passive: true })
    return () => removeEventListener("pointermove", onMove)
  }, [])
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2 overflow-clip">
      <div className="dots absolute inset-0" />
      <div ref={lit} className="dots-lit absolute inset-0" />
    </div>
  )
}
