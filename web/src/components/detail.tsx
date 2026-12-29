import { useEffect, useState } from "react"
import NumberFlow from "@number-flow/react"
import { Tabs } from "@base-ui/react/tabs"
import { cn } from "cn"
import { ArrowLeft, Download, FileCode2, Maximize2 } from "lucide-react"
import { motion } from "motion/react"
import { Code } from "@/components/code"
import { CopyButton } from "@/components/copy-button"
import { Preview } from "@/components/preview"
import { Button, buttonVariants } from "@/components/ui/button"
import { ABOUT, type Diagram, SOURCES, type Source, dateOf, fileOf, keyOf, loadFile, versionOf } from "@/data"
import { href } from "@/route"
import { t } from "@/text"

const enter = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.3, ease: [0.23, 1, 0.32, 1] } } as const

export function Detail({ diagram, version }: { diagram: Diagram; version?: number }) {
  const key = keyOf(diagram), { shown, latest, pinned } = versionOf(diagram, version)
  const pull = `domain-atlas pull ${key}`
  return (
    <main className="mx-auto w-full max-w-[1248px] px-4 pt-6 pb-24 sm:px-6">
      <a href={href({})} className={cn(buttonVariants({ variant: "ghost" }), "-ml-2.5 text-muted-foreground")}><ArrowLeft />{t("全部", "All")}</a>
      <div className="mt-4 grid grid-cols-1 items-center gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <a href={href({ key, open: true, version: pinned })} aria-label={`${t("打开图", "Open diagram")}: ${shown.name}`} className="group relative block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Preview diagram={diagram} version={shown.version} className="aspect-video border" />
          <span className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground shadow-sm transition-[scale] duration-150 ease-out-strong group-active:scale-97"><Maximize2 className="size-3.5" />{t("打开图", "Open diagram")}</span>
        </a>
        <motion.div {...enter}>
          <h1 className="text-3xl font-semibold">{shown.name}</h1>
          <p className="mt-1.5 font-mono text-sm text-muted-foreground">{diagram.project} · {t("版本", "version")} {shown.version}{pinned && <span className="text-amber-700 dark:text-amber-400"> · {t("旧版本", "old version")}</span>}</p>
          <p className="mt-4 max-w-[40em] leading-relaxed text-foreground/80">{shown.intro}</p>
          <dl className="mt-7 grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-5 lg:grid-cols-3">
            {shown.stats.map(s => (
              <div key={s.label} className="flex flex-col-reverse">
                <dt className="text-sm text-muted-foreground">{s.label}</dt>
                <dd className="text-2xl font-semibold tabular-nums"><NumberFlow value={s.value} /></dd>
              </div>
            ))}
          </dl>
        </motion.div>
      </div>
      <motion.div {...enter} transition={{ ...enter.transition, delay: 0.06 }} className="mt-14 grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Files diagram={diagram} version={shown.version} />
        <aside className="min-w-0 space-y-10">
          <section>
            <h2 className="text-lg font-semibold">{t("接着改", "Continue editing")}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("项目在本地就直接改，改完再发布一次。不在本地，用这条命令取回最新的源文件。", "Edit the project if you have it, then publish again. Otherwise fetch the latest source files with this command.")}</p>
            <div className="mt-3 flex items-center gap-2 rounded-xl border bg-card py-1 pr-1 pl-3.5">
              <code className="flex-1 overflow-x-auto font-mono text-[13px] whitespace-nowrap">{pull}</code>
              <CopyButton text={pull} label={t("复制命令", "Copy command")} />
            </div>
            <a href={`${fileOf(diagram, shown.version, "index.html")}?download`} download="index.html" className={cn(buttonVariants({ variant: "outline" }), "mt-3")}><FileCode2 />{t("下载网页，双击就能看", "Download the page, opens on its own")}</a>
          </section>
          <section>
            <h2 className="text-lg font-semibold">{t("历史版本", "History")}</h2>
            <ol className="mt-3 overflow-hidden rounded-lg border bg-card">
              {diagram.versions.map(v => (
                <li key={v.version} className="border-t first:border-t-0">
                  <a
                    href={href({ key, version: v === latest ? undefined : v.version })}
                    aria-current={v === shown || undefined}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm outline-none transition-colors duration-150 hover:bg-muted/60 focus-visible:bg-muted aria-[current]:bg-muted"
                  >
                    <span className="w-5 font-mono font-medium">{v.version}</span>
                    <span className="flex-1 text-muted-foreground tabular-nums">{dateOf(v.time)}</span>
                    <span className="text-muted-foreground">{v.author}</span>
                    {v.note && <span className="w-full pl-9 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{v.note}</span>}
                  </a>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </motion.div>
    </main>
  )
}

function Files({ diagram, version }: { diagram: Diagram; version: number }) {
  const [name, setName] = useState<Source>("model.yaml")
  const url = fileOf(diagram, version, name)
  const [loaded, setLoaded] = useState<{ url: string; text?: string }>(), [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    loadFile(url).then(text => live && setLoaded({ url, text }), () => live && setLoaded({ url }))
    return () => { live = false }
  }, [url, tries])
  const text = loaded?.text ?? "" // 换文件时先留着旧内容，不闪空白
  return (
    <section>
      <h2 className="sr-only">{t("源文件", "Source files")}</h2>
      <Tabs.Root value={name} onValueChange={v => setName(v as Source)}>
        <div className="flex items-center gap-2">
          <Tabs.List className="fade-x relative isolate flex min-w-0 overflow-x-auto rounded-lg bg-muted p-1">
            {SOURCES.map(s => (
              <Tabs.Tab key={s} value={s} onClick={e => e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" })} className="rounded-sm px-2.5 py-1 font-mono text-[13px] text-muted-foreground outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:text-foreground sm:px-3">{s}</Tabs.Tab>
            ))}
            <Tabs.Indicator className="absolute top-1 left-0 -z-10 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) rounded-sm bg-card shadow-sm transition-[translate,width] duration-200 ease-out-strong motion-reduce:transition-none" />
          </Tabs.List>
          <span className="ml-1 hidden text-sm text-muted-foreground md:inline">{ABOUT[name]}</span>
          <div className="ml-auto flex">
            <CopyButton text={text} label={t("复制内容", "Copy content")} />
            <a href={url} download={name} aria-label={`${t("下载", "Download")} ${name}`} className={buttonVariants({ variant: "ghost", size: "icon" })}><Download /></a>
          </div>
        </div>
        <Tabs.Panel value={name} className="mt-3 rounded-xl border bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          {loaded && loaded.text === undefined ? <p className="flex items-center gap-2 p-5 text-sm text-destructive">{t("没读到这个文件。", "Could not read this file.")}<Button variant="ghost" onClick={() => setTries(n => n + 1)}>{t("重试", "Try again")}</Button></p> : <Code text={text} name={name} />}
        </Tabs.Panel>
      </Tabs.Root>
    </section>
  )
}
