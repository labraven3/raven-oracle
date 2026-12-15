"use client";
import {useTheme} from "@/contexts/ThemeContext";
export default function ThemeToggle(){const {theme,toggleTheme}=useTheme();return <button type="button" className="ui-theme-control" onClick={toggleTheme} aria-label="Toggle color theme">{theme==="dark"?"Light":"Dark"}</button>;}
