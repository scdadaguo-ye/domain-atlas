import { useState } from "react"
import { ArrowUpRight, Search } from "lucide-react"
import { Backdrop } from "@/components/backdrop"
import { Preview } from "@/components/preview"
import { type Diagram, dateOf, keyOf } from "@/data"
import { href } from "@/route"
import { t } from "@/text"

let played = false // 入场只在第一次打开时播，返回首页不再重放

const delays = [0, 60, 110, 150, 180] // 间隔越来越短，读起来是一道波，不是节拍器

export function Home({ diagrams, onSearch }: { diagrams: Diagram[]; onSearch: () => void }) {
  const [intro] = useState(() => { const first = !played; played = true; return first })
  const rise = intro ? "rise" : ""
  const projects = new Set(diagrams.map(d => d.project)).size
  return (
    <main className="mx-auto w-full max-w-[1248px] px-4 pb-24 sm:px-6">
      <header className="relative isolate py-20 text-center sm:py-24">
        <Backdrop />
        <h1 className={`${rise} text-4xl font-semibold sm:text-5xl`}>{t("领域图库", "Domain gallery")}</h1>
        <p className={`${rise} mt-4 text-base text-muted-foreground`}>{diagrams.length ? t(`${projects} 个项目，${diagrams.length} 张图`, `Projects: ${projects}, diagrams: ${diagrams.length}`) : t("还没有图", "Nothing here yet")}</p>
        <button
          type="button"
          onClick={onSearch}
          style={{ "--delay": "80ms" } as React.CSSProperties}
          className={`${rise} mx-auto mt-8 flex h-11 w-full max-w-md items-center gap-2.5 rounded-lg border bg-card px-3.5 text-sm text-muted-foreground shadow-xs outline-none transition-[border-color,box-shadow,scale] duration-150 ease-out-strong hover:border-foreground/25 hover:shadow-md focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.985]`}
        >
          <Search className="size-4" />
          {t("搜项目，或直接搜图上的概念", "Search projects or any concept")}
          <kbd className="ml-auto rounded-md border bg-muted px-1.5 py-0.5 font-mono text-xs">⌘K</kbd>
        </button>
      </header>
      {!diagrams.length && (
        <div className="mx-auto max-w-md text-center text-sm text-muted-foreground">
          <p>{t("在有 model.yaml 的目录运行下面的命令，图就会出现在这里。", "Run this in a directory that has a model.yaml, and the diagram shows up here.")}</p>
          <code className="mt-3 inline-block rounded-lg border bg-card px-3.5 py-2 font-mono text-[13px]">domain-atlas publish .</code>
        </div>
      )}
      <ul className="grid gap-6 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]">
        {diagrams.map((d, i) => (
          <li key={keyOf(d)} className={rise} style={{ "--delay": `${120 + delays[Math.min(i, 4)]}ms` } as React.CSSProperties}>
            <Card diagram={d} />
          </li>
        ))}
      </ul>
    </main>
  )
}

function Card({ diagram }: { diagram: Diagram }) {
  const [latest] = diagram.versions
  return (
    <a
      href={href({ key: keyOf(diagram) })}
      onPointerMove={e => { // 光圈跟着指针，变量只设在这张卡片自己身上
        const box = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty("--x", `${e.clientX - box.left}px`)
        e.currentTarget.style.setProperty("--y", `${e.clientY - box.top}px`)
      }}
      className="spotlight group relative flex h-full flex-col rounded-xl border bg-card outline-none transition-[translate,box-shadow,scale] duration-200 ease-out-strong focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.985] pointer-fine:hover:-translate-y-0.5 pointer-fine:hover:shadow-[0_2px_2px_rgb(0_0_0/.04),0_12px_24px_-8px_rgb(0_0_0/.1)]"
    >
      <div className="p-1.5"><Preview diagram={diagram} version={latest.version} radius={8} className="aspect-video border" /></div>
      <div className="flex flex-1 flex-col px-5 pt-3 pb-5">
        <h2 className="flex items-center gap-1 text-lg font-semibold">
          {latest.name}
          <ArrowUpRight aria-hidden className="size-4 -translate-x-1 translate-y-1 opacity-0 transition-[translate,opacity] duration-200 ease-out-strong pointer-fine:group-hover:translate-0 pointer-fine:group-hover:opacity-100" />
        </h2>
        <p className="font-mono text-xs text-muted-foreground">{diagram.project}</p>
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-foreground/75">{latest.intro}</p>
        <p className="mt-auto flex justify-between pt-5 text-xs text-muted-foreground tabular-nums"><span>{dateOf(latest.time)}</span><span>{latest.author}</span></p>
      </div>
    </a>
  )
}
