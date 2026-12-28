import { Moon, Sun } from "lucide-react"
import { useTheme } from "@/components/theme-provider"
import { t } from "@/text"

export function ThemeButton({ className }: { className: string }) {
  const { setTheme } = useTheme()
  const flip = () => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")
  return <button type="button" className={className} onClick={flip} aria-label={t("切换深色和浅色", "Toggle dark mode")}><Sun className="dark:hidden" /><Moon className="hidden dark:block" /></button>
}
