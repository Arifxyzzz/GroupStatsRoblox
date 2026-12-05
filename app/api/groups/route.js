import { NextResponse } from "next/server";

const ROBLOX_GROUP_API = "https://groups.roblox.com/v1/groups";
const ROBLOX_USERS_API = "https://groups.roblox.com/v1/groups";
const THUMBNAIL_API = "https://thumbnails.roblox.com/v1/users/avatar-headshot";

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCache(key, value) {
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; RobloxGroupProxy/1.0)",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function getGroupInfo(groupId) {
  return fetchJson(`${ROBLOX_GROUP_API}/${groupId}`);
}

async function getGroupMembers(groupId, limit = 100) {
  const url = `${ROBLOX_USERS_API}/${groupId}/users?limit=${limit}&sortOrder=Asc`;
  return fetchJson(url);
}

async function getAvatarUrls(userIds) {
  if (!userIds.length) return {};
  const idsParam = userIds.join(",");
  const url = `${THUMBNAIL_API}?userIds=${idsParam}&size=100x100&format=Png&isCircular=false`;
  const data = await fetchJson(url);
  const map = {};
  for (const item of data.data || []) {
    map[item.targetId] = item.imageUrl || "";
  }
  return map;
}

function pickRandom(arr, count) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const groupId = searchParams.get("id");

  if (!groupId || !/^\d+$/.test(groupId)) {
    return NextResponse.json(
      { error: "Parameter 'id' wajib berupa angka (Group ID)" },
      { status: 400 }
    );
  }

  const cacheKey = `group:${groupId}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cached: true });
  }

  try {
    const [groupInfo, membersData] = await Promise.all([
      getGroupInfo(groupId),
      getGroupMembers(groupId, 100).catch(() => ({ data: [], count: 0 })),
    ]);

    const memberList = (membersData.data || [])
      .map((entry) => ({
        userId: entry.user?.userId,
        username: entry.user?.username,
        displayName: entry.user?.displayName,
      }))
      .filter((m) => m.userId);

    const totalCount =
      typeof groupInfo.memberCount === "number" && groupInfo.memberCount > 0
        ? groupInfo.memberCount
        : membersData.count || memberList.length;

    const randomPicks = pickRandom(memberList, 3);
    const avatarUrls = await getAvatarUrls(randomPicks.map((m) => m.userId));

    const avatars = randomPicks.map((m) => ({
      userId: m.userId,
      username: m.username,
      displayName: m.displayName,
      avatarUrl: avatarUrls[m.userId] || "",
    }));

    const result = {
      id: groupInfo.id,
      name: groupInfo.name,
      description: groupInfo.description,
      owner: groupInfo.owner
        ? {
            userId: groupInfo.owner.userId,
            username: groupInfo.owner.username,
            displayName: groupInfo.owner.displayName,
          }
        : null,
      memberCount: totalCount,
      avatars,
    };

    setCache(cacheKey, result);

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: "Gagal mengambil data grup", detail: String(err) },
      { status: 502 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
