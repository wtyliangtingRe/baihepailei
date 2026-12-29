/**
 * @param {import('./publicRelease').CatalogEquivalenceGroup[]} groups
 * @param {{workId: string, title: string, identity: {state: string, provider: string, siteId: string}}[]} records
 * @param {{workId: string, media: {group: string}}[]} [mediaRecords]
 * @param {ReadonlyMap<string, {media: {group: string}}>} [recovered]
 * @returns {Map<string, string>}
 */
function reviewedProviderAliases(groups, records, mediaRecords, recovered) {
  const aliases = new Map()
  const reviewed = groups.filter(group => group.providerDuplicate || group.reviewedVolumes)
  if (!reviewed.length) return aliases
  const byId = new Map(records.map(record => [record.workId, record]))
  const volumes = reviewed.filter(group => group.reviewedVolumes)
  // Bangumi gives individual books separate IDs. Bind only explicitly documented
  // editions to a full-series record. Leave the actual source identities intact.
  if (volumes.length) {
    const media = new Map((mediaRecords || records).map(row => [row.workId, recovered?.get(row.workId)?.media.group ?? row.media?.group]))
    for (const group of volumes) {
      const { seriesSiteId, title, editions } = group.reviewedVolumes
      const [series, ...ids] = group.workIds
      const anchor = byId.get(series)?.identity
      if (group.providerDuplicate || group.primaryWorkId !== series || !title ||
          anchor?.state !== 'exact' || anchor.provider !== 'anilist' || !seriesSiteId ||
          anchor.siteId !== seriesSiteId || media.get(series) !== 'manga' ||
          ids.length < 2 || Object.keys(editions).length !== ids.length) {
        throw new Error(`Invalid volume group: ${group.groupId}`)
      }
      const numbers = new Set()
      const links = new Set()
      const sites = new Set()
      for (const id of ids) {
        const record = byId.get(id)
        const { siteId, volume, publisherUrl } = editions[id] || {}
        const match = /^catalog-bangumi-([1-9]\d*)$/.exec(siteId)
        if (!match || record?.identity.state !== 'exact' || record.identity.provider !== 'bangumi-subject' ||
            record.identity.siteId !== siteId || media.get(id) !== 'manga' ||
            !Number.isSafeInteger(volume) || volume < 1 || record.title !== `${title} (${volume})` ||
            !group.sources?.includes(`https://bgm.tv/subject/${match[1]}`) ||
            !publisherUrl?.startsWith('https://') || !group.sources.includes(publisherUrl) ||
            numbers.has(volume) || links.has(publisherUrl) || sites.has(siteId) || aliases.has(id)) {
          throw new Error(`Unbound volume: ${group.groupId}/${id}`)
        }
        numbers.add(volume)
        links.add(publisherUrl)
        sites.add(siteId)
        aliases.set(id, editions[ids[0]].siteId)
      }
    }
  }
  for (const group of reviewed) {
    if (!group.providerDuplicate) continue
    const { provider, siteIds } = group.providerDuplicate
    const primary = siteIds[group.workIds[0]]
    if (!primary || group.workIds.length < 2 || Object.keys(siteIds).length !== group.workIds.length ||
        new Set(Object.values(siteIds)).size !== group.workIds.length) {
      throw new Error(`Invalid duplicate membership: ${group.groupId}`)
    }
    for (const id of group.workIds) {
      const identity = byId.get(id)?.identity
      if (identity?.state !== 'exact' || identity.provider !== provider || identity.siteId !== siteIds[id] ||
          aliases.has(id)) throw new Error(`Unbound duplicate provider ID: ${group.groupId}/${id}`)
      aliases.set(id, primary)
    }
  }
  return aliases
}

exports.reviewedProviderAliases = reviewedProviderAliases
