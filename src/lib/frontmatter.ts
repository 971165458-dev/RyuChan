import yaml from 'js-yaml'

export function parseFrontmatter(text: string): { data: any, content: string } {
    const match = text.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/)
    if (match) {
        try {
            const data = yaml.load(match[1])
            return { data, content: match[2] }
        } catch (e) {
            console.error('Failed to parse frontmatter', e)
        }
    }
    return { data: {}, content: text }
}

export function stringifyFrontmatter(data: any, content: string): string {
    return `---\n${yaml.dump(data)}---\n${content}`
}
