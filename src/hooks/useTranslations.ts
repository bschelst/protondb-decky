import { useState } from 'react'
import languages from '../lib/translations'

export type TranslationKey = keyof (typeof languages)['en']

const LOCALE_ALIASES: Record<string, keyof typeof languages> = {
  tchinese: 'zhTw',
  'zh-tw': 'zhTw',
  zh_tw: 'zhTw',
  'zh-hant': 'zhTw',
  zh_hant: 'zhTw',
  schinese: 'zhCn',
  'zh-cn': 'zhCn',
  zh_cn: 'zhCn',
  'zh-hans': 'zhCn'
}

export function getCurrentLanguage(): keyof typeof languages {
  const rawLang = window.LocalizationManager?.m_rgLocalesToUse?.[0]
  if (!rawLang) return 'en'
  const lower = rawLang.toLowerCase()
  if (LOCALE_ALIASES[lower]) {
    return LOCALE_ALIASES[lower]
  }
  const lang = rawLang.replace(/-([a-z])/g, (_, letter: string) =>
    letter.toUpperCase()
  ) as keyof typeof languages
  return languages[lang] ? lang : 'en'
}

export function translate(
  key: TranslationKey,
  lang: keyof typeof languages = getCurrentLanguage()
): string {
  const langStrings = languages[lang] as Record<string, string>
  const enStrings = languages.en as Record<string, string>
  if (langStrings?.[key]?.length) {
    return langStrings[key]
  } else if (enStrings?.[key]?.length) {
    return enStrings[key]
  } else {
    return key
  }
}

export function getTranslations(): Record<TranslationKey, string> {
  const lang = getCurrentLanguage()
  const enStrings = languages.en as Record<string, string>
  const langStrings = languages[lang] as Record<string, string>
  const result = {} as Record<TranslationKey, string>
  for (const key of Object.keys(enStrings) as TranslationKey[]) {
    result[key] = langStrings?.[key]?.length ? langStrings[key] : enStrings[key]
  }
  return result
}

function useTranslations() {
  const [lang] = useState(getCurrentLanguage())
  return function (key: TranslationKey): string {
    return translate(key, lang)
  }
}

export default useTranslations
