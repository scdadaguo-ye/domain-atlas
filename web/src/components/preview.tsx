import { cn } from "cn"
import { motion } from "motion/react"
import { type Diagram, fileOf, keyOf } from "@/data"

// 预览图是整个站的主角：同一个 layoutId 贯穿卡片、详情、全屏，切换时它自己平滑变过去
export const MORPH = { type: "spring", duration: 0.45, bounce: 0.08 } as const

export function Preview({ diagram, version, className, radius = 12, image = "inset-x-0 top-0 w-full", imageStyle, children }: {
  diagram: Diagram; version: number; className?: string; radius?: number; image?: string; imageStyle?: React.CSSProperties; children?: React.ReactNode
}) {
  return (
    <motion.div
      layoutId={`preview-${keyOf(diagram)}`}
      transition={MORPH}
      style={{ borderRadius: radius }}
      className={cn("relative overflow-hidden bg-white", className)}
    >
      {/* 图和外框各有各的 layoutId：两边大小都变，只给外框的话图会一下跳到新尺寸 */}
      <motion.img
        layoutId={`picture-${keyOf(diagram)}`}
        transition={MORPH}
        src={fileOf(diagram, version, "preview.svg")}
        alt=""
        draggable={false}
        style={imageStyle}
        className={cn("absolute h-auto max-w-none", image)}
      />
      {children}
    </motion.div>
  )
}
