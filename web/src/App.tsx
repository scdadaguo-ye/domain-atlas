import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Search as SearchIcon } from "lucide-react"
import { AnimatePresence, MotionConfig, motion } from "motion/react"
import { Detail } from "@/components/detail"
import { Home } from "@/components/home"
import { Search } from "@/components/search"
import { ThemeButton } from "@/components/theme-button"
import { Button, buttonVariants } from "@/components/ui/button"
import { Viewer } from "@/components/viewer"
import { type Diagram, keyOf, loadDiagrams } from "@/data"
import { useRoute } from "@/route"
import { t } from "@/text"

export default function App() {
  const [diagrams, setDiagrams] = useState<Diagram[]>()
  const [failed, setFailed] = useState(false)
  const [searching, setSearching] = useState(false)
  const route = useRoute(), diagram = diagrams?.find(d => keyOf(d) === route.key), page = diagram ? keyOf(diagram) : "home"

  useEffect(() => { loadDiagrams().then(setDiagrams, () => setFailed(true)) }, [])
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
        {failed && <p className="p-16 text-center text-muted-foreground">{t("没读到数据，刷新一下试试。", "Could not load the gallery. Try reloading.")}</p>}
        {diagrams && (
          <AnimatePresence mode="popLayout" initial={false}>
            {/* animate 不能省：离场到一半又切回来时，靠它把透明度恢复 */}
            <motion.div key={page} initial={{ opacity: 1 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              {diagram ? <Detail diagram={diagram} version={route.version} /> : <Home diagrams={diagrams} onSearch={search} />}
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
      <a href="#/" className="rounded-md font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{t("领域图库", "Domain gallery")}</a>
      {!home && <Button variant="ghost" className="ml-auto text-muted-foreground" onClick={onSearch}><SearchIcon />{t("搜索", "Search")}<kbd className="hidden font-mono text-xs sm:inline">⌘K</kbd></Button>}
      <ThemeButton className={buttonVariants({ variant: "ghost", size: "icon", className: home ? "ml-auto" : "" })} />
    </div>
  )
}
