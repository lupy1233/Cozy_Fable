'use client';

import { useEffect, useState } from 'react';
import { parseSettingsHash, type SettingsView } from './settings-themes';

// cat mai cautam o adresa noua dupa un clic, unde browserul nu ne anunta singur
const AFTER_CLICK_MS = [0, 50, 150, 400, 1000];

/**
 * Tema si randul deschise, citite din # si tinute la zi. Un <a href="#…"> da „hashchange”, dar
 * Link si router.push din Next schimba adresa prin history.pushState, fara eveniment si uneori
 * la cateva zeci de ms dupa clic (clopotelul). Navigation API anunta orice schimbare; unde
 * lipseste, recitim # de cateva ori dupa clic.
 */
export function useSettingsView(): SettingsView {
  const [view, setView] = useState<SettingsView>({ theme: null, anchor: null });
  useEffect(() => {
    const read = () => {
      const next = parseSettingsHash(window.location.hash);
      setView((prev) => (prev.theme === next.theme && prev.anchor === next.anchor ? prev : next));
    };
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);

    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const timers = new Set<number>();
    const readIn = (ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        read();
      }, ms);
      timers.add(id);
    };
    const afterClick = () => AFTER_CLICK_MS.forEach(readIn);
    // Next scrie adresa dintr-un useInsertionEffect, unde React nu permite setState: citim imediat dupa
    const afterChange = () => readIn(0);
    if (navigation) navigation.addEventListener('currententrychange', afterChange);
    else document.addEventListener('click', afterClick);

    return () => {
      window.removeEventListener('hashchange', read);
      window.removeEventListener('popstate', read);
      navigation?.removeEventListener('currententrychange', afterChange);
      document.removeEventListener('click', afterClick);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);
  return view;
}
