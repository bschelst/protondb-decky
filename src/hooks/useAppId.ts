import { fetchNoCors } from '@decky/api'
import { useEffect, useState } from 'react'
import { appTypes } from '../constants'
import { useParams } from './useParams'

function cleanString(str: string) {
  return str
    .replace(/['"\u0040\u0026\u2122\u00ae]/g, '')
    .toLowerCase()
    .trim()
}

// Real Steam ids stay below this, non-Steam shortcuts have the high bit set
const NON_STEAM_ID_START = 0x80000000

const useAppId = () => {
  const [appId, setAppId] = useState<string>()
  const { appid: pathId } = useParams<{ appid: string }>()

  useEffect(() => {
    let ignore = false
    async function getNonSteamAppId(gameName: string | undefined) {
      // Clear first, otherwise the id of the previous game stays during the lookup
      setAppId(undefined)
      if (!gameName) return

      try {
        const res = await fetchNoCors(
          `https://steamcommunity.com/actions/SearchApps/${encodeURIComponent(gameName)}`,
          {
            method: 'GET'
          }
        );

        if (res.status === 200) {
          const options = await res.json() as {
            appid: string
            name: string
          }[]
          if (ignore) return
          const cleanedGameName = cleanString(gameName)
          const appId = options.find((o) => {
            return o.name && cleanString(o.name) === cleanedGameName
          })?.appid
          setAppId(appId)
          return
        }
      } catch (error) {
       console.error(error);
      }
    }
    // Only plain positive numbers, the url value ends up in our requests
    const isSteamId =
      /^[1-9]\d*$/.test(pathId) && Number(pathId) < NON_STEAM_ID_START
    const appDetails = appStore.GetAppOverviewByGameID(parseInt(pathId))
    const isSteamGame = Boolean(
      appTypes[appDetails?.app_type as keyof typeof appTypes]
    )
    // Steam has not always loaded the overview yet, the id from the url is enough then.
    // When it is loaded we trust the type, so soundtracks and such get no badge
    if (isSteamGame || (!appDetails && isSteamId)) {
      setAppId(pathId)
    } else {
      getNonSteamAppId(appDetails?.display_name)
    }
    return () => {
      ignore = true
    }
  }, [pathId])
  return appId
}

export default useAppId
