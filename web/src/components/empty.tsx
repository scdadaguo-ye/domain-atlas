import type { LucideIcon } from "lucide-react"

/** 整页没有内容可看时：说清楚怎么回事，给一个能点的下一步 */
export function Empty({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children: React.ReactNode }) {
  return (
    <main className="rise mx-auto flex max-w-md flex-col items-center px-4 pt-[22vh] pb-24 text-center">
      <Icon aria-hidden className="size-12 text-muted-foreground" strokeWidth={1.25} />
      <h1 className="mt-5 text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{text}</p>
      <div className="mt-6">{children}</div>
    </main>
  )
}
