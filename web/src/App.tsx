import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { BookOpen, CloudAlert, FileQuestion, RotateCw, Search as SearchIcon } from "lucide-react"
import { AnimatePresence, MotionConfig, motion } from "motion/react"
import { Detail } from "@/components/detail"
import { Empty } from "@/components/empty"
import { Home } from "@/components/home"
import { Search } from "@/components/search"
import { ThemeButton } from "@/components/theme-button"
import { Button, buttonVariants } from "@/components/ui/button"
import { Viewer } from "@/components/viewer"
import { type Diagram, keyOf, loadDiagrams } from "@/data"
import { href, useRoute } from "@/route"
import { t } from "@/text"

export default function App() {
  const [diagrams, setDiagrams] = useState<Diagram[]>()
  const [failed, setFailed] = useState(false), [busy, setBusy] = useState(false)
  const [searching, setSearching] = useState(false)
  const route = useRoute(), diagram = diagrams?.find(d => keyOf(d) === route.key), page = diagram ? keyOf(diagram) : route.key ? "missing" : "home"

  const load = useCallback(async () => {
    setBusy(true)
    const { promise: seen, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 400) // 失败得再快，图标也转一下，看得出试过了
    try { setDiagrams(await loadDiagrams()) } catch { await seen; setFailed(true) }
    setBusy(false)
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearching(s => !s) } }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])
  useEffect(() => {
    const site = t("领域图库", "Domain gallery")
    document.title = diagram ? `${diagram.versions[0].name} · ${site}` : site
  }, [diagram])

  // 进详情回到顶部，返回首页回到原来的位置
  const homeAt = useRef(0), last = useRef(page)
  useEffect(() => {
    const onScroll = () => { if (last.current === "home") homeAt.current = scrollY }
    addEventListener("scroll", onScroll, { passive: true })
    return () => removeEventListener("scroll", onScroll)
  }, [])
  useLayoutEffect(() => {
    if (last.current === page) return
    last.current = page
    scrollTo(0, page === "home" ? homeAt.current : 0)
  }, [page])

  const search = () => setSearching(true)
  return (
    <MotionConfig reducedMotion="user">
      <div inert={Boolean(diagram && route.open)}>
        <Bar home={page === "home"} onSearch={search} />
        {failed && !diagrams && (
          <Empty icon={CloudAlert} title={t("没读到图库", "Could not load the gallery")} text={t("可能是网络断了，或者图库正在重启。已经发布的图不受影响。", "The network may be down, or the gallery is restarting. Published diagrams are safe.")}>
            <Button variant="outline" aria-busy={busy} onClick={load}><RotateCw className={busy ? "animate-spin motion-reduce:animate-none" : ""} />{t("重试", "Try again")}</Button>
          </Empty>
        )}
        {diagrams && (
          <AnimatePresence mode="popLayout" initial={false}>
            {/* animate 不能省：离场到一半又切回来时，靠它把透明度恢复 */}
            <motion.div key={page} initial={{ opacity: 1 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              {diagram ? <Detail diagram={diagram} version={route.version} /> : page === "home" ? <Home diagrams={diagrams} onSearch={search} /> : (
                <Empty icon={FileQuestion} title={t("没有这张图", "No such diagram")} text={t(`图库里找不到「${route.key}」。可能链接写错了，或者图改了名字。`, `“${route.key}” is not in the gallery. The link may be wrong, or the diagram was renamed.`)}>
                  <a href={href({})} className={buttonVariants({})}>{t("看全部图", "See all diagrams")}</a>
                </Empty>
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
      <AnimatePresence>
        {diagram && route.open && <Viewer key={page} diagram={diagram} version={route.version} concept={route.concept} />}
      </AnimatePresence>
      {diagrams && <Search diagrams={diagrams} open={searching} onOpenChange={setSearching} />}
    </MotionConfig>
  )
}

function Bar({ home, onSearch }: { home: boolean; onSearch: () => void }) {
  return (
    <div className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b bg-background/80 px-4 backdrop-blur-md sm:px-6">
      <a href="#/" className="mr-auto rounded-md font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{t("领域图库", "Domain gallery")}</a>
      {!home && <Button variant="ghost" className="text-muted-foreground" onClick={onSearch}><SearchIcon />{t("搜索", "Search")}<kbd className="hidden font-mono text-xs sm:inline">⌘K</kbd></Button>}
      {/* noreferrer：不把内网地址带给外面的网站 */}
      <a href={t("https://scdadaguo-ye.github.io/domain-atlas/zh/", "https://scdadaguo-ye.github.io/domain-atlas/")} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost", className: "text-muted-foreground" })}><BookOpen />{t("使用说明", "Guide")}</a>
      <ThemeButton className={buttonVariants({ variant: "ghost", size: "icon" })} />
    </div>
  )
}
