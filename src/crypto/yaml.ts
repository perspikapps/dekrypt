/** @format */

import {
    Document,
    isAlias,
    isMap,
    isScalar,
    isSeq,
    parseAllDocuments,
    Scalar,
    YAMLMap,
    YAMLSeq,
    type Node,
    Pair,
} from 'yaml'
import { fail } from './errors'
import {
    Comment,
    formatFloat,
    MapNode,
    Time,
    toInt,
    type Leaf,
    type Value,
} from './tree'

const MAX_NODES = 200_000
const MAX_DEPTH = 200

/**
 * Resolves a plain scalar exactly as go-yaml v3 does, because SOPS hashes the resolved value.
 * Notably 0777 is octal, 1_000 is an integer, dates are timestamps, and yes/no are text.
 */
export function resolvePlain(text: string, encrypted: boolean): Leaf | null {
    if (/^(~|null|Null|NULL|)$/.test(text)) return null
    if (/^(true|True|TRUE)$/.test(text)) return true
    if (/^(false|False|FALSE)$/.test(text)) return false
    if (/^[+]?\.(inf|Inf|INF)$/.test(text)) return Infinity
    if (/^-\.(inf|Inf|INF)$/.test(text)) return -Infinity
    if (/^\.(nan|NaN|NAN)$/.test(text)) return NaN
    if (!/^[-+.\d]/.test(text)) return text

    const time = resolveTime(text)
    if (time) return time

    const plain = text[0] === '.' ? text : text.replaceAll('_', '')
    const int =
        /^([-+]?)(0[xX][\da-fA-F]+|0[bB][01]+|0[oO]?[0-7]+|0|[1-9]\d*)$/.exec(
            plain
        )
    if (int) {
        const digits = /^0[0-7]/.test(int[2]) ? `0o${int[2].slice(1)}` : int[2]
        const value = BigInt(digits)
        return toInt(int[1] === '-' ? -value : value, encrypted)
    }
    if (/^[-+]?(\.\d+|\d+(\.\d*)?)([eE][-+]?\d+)?$/.test(plain)) {
        const value = Number(plain)
        if (Number.isFinite(value)) return value
    }
    return text
}

function resolveTime(text: string): Time | undefined {
    const m =
        /^(\d{4})-(\d\d?)-(\d\d?)(?:(?:[Tt](\d\d?):(\d\d?):(\d\d?)(?:[.,](\d+))?(Z|[-+]\d\d:\d\d))|(?: +(\d\d?):(\d\d?):(\d\d?)(?:[.,](\d+))?))?$/.exec(
            text
        )
    if (!m) return
    const [year, month, day] = [m[1], m[2], m[3]].map(Number)
    const [hour, minute, second] = [
        m[4] ?? m[9] ?? '0',
        m[5] ?? m[10] ?? '0',
        m[6] ?? m[11] ?? '0',
    ].map(Number)
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    const days =
        [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
            month - 1
        ] ?? 0
    if (day < 1 || day > days || hour > 23 || minute > 59 || second > 59) return
    const p = (n: number) => String(n).padStart(2, '0')
    const nanos = (m[7] ?? m[12] ?? '').slice(0, 9).replace(/0+$/, '')
    const zone = !m[8] || /^[-+]00:00$/.test(m[8]) ? 'Z' : m[8]
    return new Time(
        `${m[1]}-${p(month)}-${p(day)}T${p(hour)}:${p(minute)}:${p(second)}${nanos && `.${nanos}`}${zone}`
    )
}

const typeName = (value: Leaf | null) =>
    value === null
        ? 'null'
        : value instanceof Time
          ? 'timestamp'
          : { string: 'str', bigint: 'int', number: 'float', boolean: 'bool' }[
                typeof value as string
            ]

const comments = (text: string | null | undefined, inline = false): Comment[] =>
    (text ?? '')
        .split('\n')
        .filter(Boolean)
        .map((line) => new Comment(line === ' ' ? '' : line, inline))

export function parseYaml(text: string, encrypted: boolean): MapNode[] {
    // sops writes an empty collection that holds comments with its closing bracket at column 0, which strict
    // parsers reject. Only done on encrypted files, where the MAC would reveal an unintended change.
    if (encrypted)
        text = text.replace(/([[{]\n(?:( *)#.*\n)+) *([\]}])/g, '$1$2$3')
    // The failsafe schema keeps every scalar as text: resolvePlain gives it its type.
    const docs = parseAllDocuments(text, {
        schema: 'failsafe',
        logLevel: 'silent',
    })
    if (!Array.isArray(docs))
        return fail('malformed', 'The YAML file is empty.')

    let count = 0
    const convert = (doc: Document.Parsed) => {
        const read = (
            node: Node | null,
            depth: number
        ): { before: Comment[]; value: Value } => {
            // Aliases are expanded, as SOPS does. The limits stop alias bombs and self-references.
            if (++count > MAX_NODES || depth > MAX_DEPTH)
                fail(
                    'unsupported',
                    'The YAML file is too large or too deeply nested.'
                )
            if (!node) return { before: [], value: null }
            const before = comments(node.commentBefore)
            if (isAlias(node)) {
                const target = node.resolve(doc)
                if (!target)
                    fail(
                        'malformed',
                        'The YAML file refers to an anchor that does not exist.'
                    )
                return {
                    before: [...before, ...comments(node.comment, true)],
                    value: read(target as Node, depth + 1).value,
                }
            }
            if (
                node.tag &&
                !/^tag:yaml\.org,2002:(str|map|seq|int|float|bool|null|timestamp|merge)$/.test(
                    node.tag
                )
            ) {
                fail(
                    'unsupported',
                    'The YAML file uses explicit tags, which cannot be preserved.'
                )
            }
            if (isScalar(node)) {
                const tag = node.tag?.split(':')[2]
                const typed = tag ? tag !== 'str' : node.type === Scalar.PLAIN
                let value = typed
                    ? resolvePlain(node.source ?? '', encrypted)
                    : String(node.value ?? '')
                // sops itself writes whole floats as "!!float 3".
                if (tag === 'float' && typeof value === 'bigint')
                    value = Number(value)
                if (
                    tag &&
                    tag !== typeName(value) &&
                    !(tag === 'merge' && value === '<<')
                )
                    fail(
                        'malformed',
                        'The YAML file has a tag that does not match its value.'
                    )
                return {
                    before: [...before, ...comments(node.comment, true)],
                    value,
                }
            }
            const items: (Comment | [string, Value] | Value)[] = []
            let filled = false
            if (isMap(node)) {
                for (const pair of node.items as Pair<Node, Node | null>[]) {
                    const key = read(pair.key, depth + 1)
                    if (typeof key.value !== 'string')
                        fail(
                            'unsupported',
                            'SOPS only supports text keys. Put number, date, boolean or null keys in quotes.'
                        )
                    const value = read(pair.value, depth + 1)
                    // A comment between a key and its block belongs to the block. Moving it out could leave it unencrypted.
                    if (
                        value.value instanceof MapNode &&
                        value.value.items.length
                    )
                        value.value.items.unshift(...value.before.splice(0))
                    else if (Array.isArray(value.value) && value.value.length)
                        value.value.unshift(...value.before.splice(0))
                    const owner =
                        isMap(pair.value) || isSeq(pair.value)
                            ? key.value
                            : undefined
                    items.push(
                        ...key.before,
                        ...value.before.map(
                            (c) => new Comment(c.text, c.inline, owner)
                        ),
                        [key.value, value.value]
                    )
                    filled = true
                }
            } else if (isSeq(node)) {
                for (const item of node.items as Node[]) {
                    const { before: b, value } = read(item, depth + 1)
                    items.push(...b, value)
                    filled = true
                }
            }
            const after = comments(node.comment)
            if (filled) items.push(...after)
            // An empty collection has nothing to hang a comment on, so it moves up to the parent.
            else before.push(...after)
            return {
                before,
                value: isMap(node)
                    ? new MapNode(items as MapNode['items'])
                    : (items as Value),
            }
        }

        const { before, value } = read(doc.contents, 0)
        if (value !== null && !(value instanceof MapNode))
            fail(
                'unsupported',
                'SOPS only supports YAML files whose top level is a mapping (key: value).'
            )
        return new MapNode([
            ...comments(doc.commentBefore),
            ...before,
            ...(value?.items ?? []),
            ...comments(doc.comment),
        ])
    }

    return docs.map((doc) => {
        const error = doc.errors[0]
        if (error?.linePos)
            fail(
                'malformed',
                'This is not valid YAML (line {0}).',
                error.linePos[0].line
            )
        if (error) fail('malformed', 'This is not valid YAML.')
        return convert(doc)
    })
}

// Text that YAML 1.1 readers would take for a boolean or a base 60 number.
const YAML_1_1 =
    /^(y|n|yes|no|on|off|=|<<|[-+]?\d[\d_]*(:[0-5]?\d)+(\.[\d_]*)?)$/i

function plain(text: string): Scalar {
    const node = new Scalar(text)
    node.type = Scalar.PLAIN
    return node
}

function scalar(value: Leaf | null): Scalar {
    if (value === null) return plain('null')
    if (typeof value === 'string') {
        const node = new Scalar(value)
        const ambiguous =
            YAML_1_1.test(value) || resolvePlain(value, true) !== value
        // Block text is only kept for simple cases: odd characters, and spaces or blank lines at an edge, are read
        // differently by different parsers.
        const text = value.replace(/\n$/, '')
        const fragile =
            !text ||
            /[^\n\x20-\x7e\xa0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]|^\s|\s$|[ \t]\n/u.test(
                text
            )
        if (ambiguous || fragile) node.type = Scalar.QUOTE_DOUBLE
        return node
    }
    if (typeof value === 'number') {
        if (Number.isNaN(value)) return plain('.nan')
        if (!Number.isFinite(value)) return plain(value > 0 ? '.inf' : '-.inf')
        const s = formatFloat(value)
        return plain(s.includes('.') ? s : `${s}.0`)
    }
    if (value instanceof Uint8Array)
        fail('unsupported', 'A value is not valid UTF-8 text.')
    return plain(value instanceof Time ? value.text : String(value))
}

export function emitYaml(docs: MapNode[]): string {
    // go-yaml only keeps a trailing comment in its block when a blank line follows it.
    let trailing = false
    const build = (value: Value): Node => {
        if (!(value instanceof MapNode) && !Array.isArray(value))
            return scalar(value)
        const isMapNode = value instanceof MapNode
        const out = isMapNode ? new YAMLMap() : new YAMLSeq()
        let pending: string[] = []
        let inline: string[] = []
        const lines = (list: string[]) => list.map((l) => l || ' ').join('\n')
        for (const item of isMapNode ? value.items : value) {
            if (item instanceof Comment) {
                ;(item.inline ? inline : pending).push(item.text)
                continue
            }
            const spaced = trailing
            trailing = false
            const node = build(
                (isMapNode ? (item as [string, Value])[1] : item) as Value
            )
            if (inline.length === 1 && isScalar(node))
                node.comment = lines(inline)
            else pending.push(...inline)
            const head: Node = isMapNode
                ? scalar((item as [string, Value])[0])
                : node
            if (pending.length) head.commentBefore = lines(pending)
            if (spaced) head.spaceBefore = true
            pending = []
            inline = []
            if (isMapNode) (out as YAMLMap).items.push(new Pair(head, node))
            else (out as YAMLSeq).items.push(node)
        }
        pending.push(...inline)
        if (pending.length) {
            out.comment = (trailing ? '\n' : '') + lines(pending)
            trailing = true
        }
        return out
    }
    return docs
        .map((tree) => {
            trailing = false
            const doc = new Document(null, { schema: 'failsafe' })
            doc.contents = build(tree) as typeof doc.contents
            return doc.toString({ indent: 4, lineWidth: 0 })
        })
        .join('---\n')
}
