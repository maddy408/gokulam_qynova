import React, { createContext, useContext, useState, useEffect } from 'react';
import { ta, en } from './t';

const LanguageContext = createContext();

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    return localStorage.getItem('gokulam_lang') || 'ta';
  });

  const setLang = (newLang) => {
    localStorage.setItem('gokulam_lang', newLang);
    setLangState(newLang);
  };

  const t = lang === 'en' ? en : ta;

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    // Fallback if component is rendered outside provider
    const storedLang = localStorage.getItem('gokulam_lang') || 'ta';
    return {
      lang: storedLang,
      setLang: (l) => localStorage.setItem('gokulam_lang', l),
      t: storedLang === 'en' ? en : ta
    };
  }
  return context;
}
