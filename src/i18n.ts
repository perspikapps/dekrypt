/** @format */

import Alpine from '@alpinejs/csp'
import { FR, type Message } from './fr'

/** A message, alone or with the values of its placeholders. Kept untranslated, so that it follows the language. */
export type Text = '' | Message | readonly [Message, ...(string | number)[]]

const wanted = navigator.languages.find((l) => /^(en|fr)\b/i.test(l)) ?? 'en'

/** Not remembered between visits, because the page stores nothing. */
export const locale = Alpine.reactive({
    lang: /^fr/i.test(wanted) ? 'fr-FR' : 'en-GB',
})

const translate = (text: string) =>
    locale.lang === 'fr-FR'
        ? (FR[text as Message] ?? text).replace(
              / (?=[:;?!»])|(?<=«) /g,
              '\u00a0'
          )
        : text

export function t(text: Text, ...values: (string | number)[]): string {
    const [message, ...all] =
        typeof text === 'string' ? [text, ...values] : text
    return translate(message).replace(/\{(\d)\}/g, (_, i) =>
        translate(String(all[i]))
    )
}

/** x-t translates the text of its element, and x-t:title its title. The English stays readable in the markup. */
export function setupTranslation() {
    Alpine.magic('t', () => t)
    Alpine.directive('t', (el, { value }, { effect }) => {
        const text = (value ? el.getAttribute(value)! : el.textContent!)
            .trim()
            .replace(/\s+/g, ' ') as Message
        effect(() => {
            if (value) el.setAttribute(value, t(text))
            else el.textContent = t(text)
        })
    })
    Alpine.effect(() => (document.documentElement.lang = locale.lang))
}
