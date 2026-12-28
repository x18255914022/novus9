Regenerate the wiki export after editing in the Qoder app:
`node scripts/export-repowiki.mjs`
or point at a custom database location:
`node scripts/export-repowiki.mjs --db ~/.qoder/qoder-knowledge/knowledge-novus9-*/wiki/wiki.v1.db`
Pages are overwritten wholesale, so prefer editing inside Qoder or the repo's own `README.md`/`DESIGN.md` over hand-editing exports.