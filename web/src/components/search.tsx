import { useState } from "react"
import { Dialog as Base } from "@base-ui/react/dialog"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { type Diagram, KIND, keyOf } from "@/data"
import { go } from "@/route"
import { t } from "@/text"

// 每天要开很多次、又是键盘触发的东西：不加任何动画，按下就在
export function Search({ diagrams, open, onOpenChange }: { diagrams: Diagram[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = useState("")
  const word = query.trim().toLowerCase()
  const change = (next: boolean) => { onOpenChange(next); if (!next) setQuery("") }
  const pick = (route: Parameters<typeof go>[0]) => { change(false); go(route) }
  const found = diagrams.filter(d => `${d.versions[0].name} ${keyOf(d)}`.toLowerCase().includes(word))
  const rank = (name: string) => { const n = name.toLowerCase(); return n === word ? 0 : n.startsWith(word) ? 1 : 2 }
  const concepts = !word ? [] : diagrams.flatMap(d => d.concepts.filter(c => c.name.toLowerCase().includes(word)).map(c => ({ d, c })))
    .sort((a, b) => rank(a.c.name) - rank(b.c.name) || a.c.name.length - b.c.name.length).slice(0, 30)
  return (
    <Base.Root open={open} onOpenChange={change}>
      <Base.Portal>
        <Base.Backdrop className="fixed inset-0 z-50 bg-black/10 dark:bg-black/40" />
        <Base.Popup className="glass fixed top-[16vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl outline-none">
          <Base.Title className="sr-only">{t("搜索", "Search")}</Base.Title>
          <Command shouldFilter={false} loop className="bg-transparent">
            <CommandInput placeholder={t("搜项目或概念", "Search projects or concepts")} value={query} onValueChange={setQuery} />
            <CommandList className="max-h-[50vh]">
              <CommandEmpty>{t(`没有找到“${query.trim()}”`, `Nothing matches “${query.trim()}”`)}</CommandEmpty>
              {found.length > 0 && (
                <CommandGroup heading={t("图", "Diagrams")}>
                  {found.map(d => (
                    <CommandItem key={keyOf(d)} value={`d ${keyOf(d)}`} onSelect={() => pick({ key: keyOf(d) })}>
                      {d.versions[0].name}<span className="truncate font-mono text-xs text-muted-foreground">{d.project}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {concepts.length > 0 && (
                <CommandGroup heading={t("图上的概念", "Concepts")}>
                  {concepts.map(({ d, c }) => (
                    <CommandItem key={`${keyOf(d)} ${c.key}`} value={`c ${keyOf(d)} ${c.key}`} onSelect={() => pick({ key: keyOf(d), open: true, concept: c.key })}>
                      <span className="shrink-0">{c.name}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.about}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{d.versions[0].name} · {KIND[c.kind]}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}
