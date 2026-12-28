import { cn } from "cn"
import { motion } from "motion/react"
import { type Diagram, fileOf, keyOf } from "@/data"

// 预览图是整个站的主角：同一个 layoutId 贯穿卡片、详情、全屏，切换时它自己平滑变过去
export const MORPH = { type: "spring", duration: 0.45, bounce: 0.08 } as const

export function Preview({ diagram, version, className, radius = 12, top = 0, children }: {
  diagram: Diagram; version: number; className?: string; radius?: number; top?: number; children?: React.ReactNode
}) {
  return (
    <motion.div
      layoutId={`preview-${keyOf(diagram)}`}
      transition={MORPH}
      style={{ borderRadius: radius }}
      className={cn("relative overflow-hidden bg-white", className)}
    >
      <motion.img
        layout="position"
        transition={MORPH}
        src={fileOf(diagram, version, "preview.svg")}
        alt=""
        draggable={false}
        style={{ top }}
        className="absolute inset-x-0 h-auto w-full"
      />
      {children}
    </motion.div>
  )
}
