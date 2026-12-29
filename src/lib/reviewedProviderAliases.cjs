/**
 * @param {import('./publicRelease').CatalogEquivalenceGroup[]} groups
 * @param {{workId: string, title: string, identity: {state: string, provider: string, siteId: string}}[]} records
 * @param {{workId: string, media: {group: string}}[]} [mediaRecords]
 * @param {ReadonlyMap<string, {media: {group: string}}>} [recovered]
 * @param {NonNullable<import('./publicIdentityReview').IdentityReview>['legacyBindings']} [legacyBindings]
 * @returns {Map<string, string>}
 */
function reviewedProviderAliases(groups, records, mediaRecords, recovered, legacyBindings) {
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
      const { seriesSiteId, title, editions, seriesPeer } = group.reviewedVolumes
      const [series, ...members] = group.workIds
      const anchor = byId.get(series)?.identity
      // Earlier manga imports carry a local key. Trust a Bangumi ID only if
      // the independently checked catalogue binding and original title agree.
      const legacy = legacyBindings?.get(series)
      // A previously matched AniList series is still a full series, not a
      // numbered Bangumi volume. Keep its independent provider claim intact.
      if (seriesPeer) {
        const peer = byId.get(seriesPeer.workId)
        const match = /^catalog-anilist-([1-9]\d*)$/.exec(seriesPeer.siteId)
        if (!legacy || !match || !members.includes(seriesPeer.workId) || seriesPeer.workId === series ||
            !seriesPeer.title || peer?.title !== seriesPeer.title || peer.identity.state !== 'exact' ||
            peer.identity.provider !== 'anilist' || peer.identity.siteId !== seriesPeer.siteId ||
            media.get(seriesPeer.workId) !== 'manga' || legacyBindings?.has(seriesPeer.workId) ||
            !group.sources?.includes(`https://anilist.co/manga/${match[1]}`)) {
          throw new Error(`Invalid volume series peer: ${group.groupId}`)
        }
      }
      const ids = seriesPeer ? members.filter(id => id !== seriesPeer.workId) : members
      const matchesLegacy = (record, binding, originalTitle, siteId) => {
        const match = /^catalog-bangumi-([1-9]\d*)$/.exec(siteId)
        return match && record?.identity.state === 'partial' && record.identity.provider === 'other' &&
          binding && binding.catalogSiteId === record.identity.siteId && binding.catalogSiteId.startsWith('work:mgv2-') &&
          binding.workId === record.workId && binding.catalogTitle === record.title &&
          binding.siteId === siteId && binding.originalTitle === originalTitle &&
          binding.media?.group === 'manga' && binding.url === `https://bgm.tv/subject/${match[1]}` &&
          group.sources?.includes(binding.url)
      }
      const validSeries = legacy
        ? matchesLegacy(byId.get(series), legacy, title, seriesSiteId) && !legacy.printEdition && ids.length >= 1
        : anchor?.state === 'exact' && anchor.provider === 'anilist' &&
          anchor.siteId === seriesSiteId && media.get(series) === 'manga' && ids.length >= 2
      if (group.providerDuplicate || group.primaryWorkId !== series || !title || !seriesSiteId ||
          !validSeries || Object.keys(editions).length !== ids.length) {
        throw new Error(`Invalid volume group: ${group.groupId}`)
      }
      const numbers = new Set()
      const links = new Set()
      const sites = new Set([seriesSiteId])
      for (const id of ids) {
        const record = byId.get(id)
        const { siteId, volume, publisherUrl } = editions[id] || {}
        const match = /^catalog-bangumi-([1-9]\d*)$/.exec(siteId)
        const binding = legacyBindings?.get(id)
        // Some historical book titles use two digits, e.g. "(02)".
        // Both the catalogue and its original-title binding must retain that exact spelling.
        const editionTitle = legacy && volume < 10 && record?.title === `${title} (0${volume})`
          ? record.title : `${title} (${volume})`
        const validEdition = legacy
          ? matchesLegacy(record, binding, editionTitle, siteId) && binding.printEdition?.isbn && binding.printEdition.url &&
            group.sources?.includes(binding.printEdition.url)
          : record?.identity.state === 'exact' && record.identity.provider === 'bangumi-subject' &&
            record.identity.siteId === siteId && media.get(id) === 'manga'
        if (!match || !validEdition ||
            !Number.isSafeInteger(volume) || volume < 1 || record.title !== editionTitle ||
            !group.sources?.includes(`https://bgm.tv/subject/${match[1]}`) ||
            !publisherUrl?.startsWith('https://') || !group.sources.includes(publisherUrl) ||
            numbers.has(volume) || links.has(publisherUrl) || sites.has(siteId) || aliases.has(id)) {
          throw new Error(`Unbound volume: ${group.groupId}/${id}`)
        }
        numbers.add(volume)
        links.add(publisherUrl)
        sites.add(siteId)
        aliases.set(id, legacy ? anchor.siteId : editions[ids[0]].siteId)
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
