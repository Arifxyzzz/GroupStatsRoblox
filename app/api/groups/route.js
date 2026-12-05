import { NextResponse } from "next/server";

const ROBLOX_GROUP_API = "https://groups.roblox.com/v1/groups";
const ROBLOX_ROLES_API = "https://groups.roblox.com/v1/groups";
const ROBLOX_ROLE_USERS_API = "https://groups.roproxy.com/v1/groups";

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

async function getGroupRoles(groupId) {
  return fetchJson(`${ROBLOX_ROLES_API}/${groupId}/roles`);
}

async function getRoleMembers(groupId, roleId, limit = 100) {
  const url = `${ROBLOX_ROLE_USERS_API}/${groupId}/roles/${roleId}/users?limit=${limit}&sortOrder=Asc`;
  return fetchJson(url);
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
    const [groupInfo, rolesData] = await Promise.all([
      getGroupInfo(groupId),
      getGroupRoles(groupId).catch(() => ({ roles: [] })),
    ]);

    const roles = rolesData.roles || [];
    const baseRole = roles.find((r) => r.isBase) || roles.find((r) => r.rank === 1);

    let baseMembers = [];
    if (baseRole) {
      try {
        const baseMembersData = await getRoleMembers(groupId, baseRole.id, 100);
        baseMembers = (baseMembersData.data || [])
          .map((entry) => ({
            userId: entry.user?.userId,
            username: entry.user?.username,
            displayName: entry.user?.displayName,
            roleId: baseRole.id,
            roleName: baseRole.name,
            roleRank: baseRole.rank,
          }))
          .filter((m) => m.userId);
      } catch {
        baseMembers = [];
      }
    }

    const randomPicks = pickRandom(baseMembers, 3);

    const totalCount =
      typeof groupInfo.memberCount === "number" && groupInfo.memberCount > 0
        ? groupInfo.memberCount
        : baseMembers.length;

    const roleList = roles.map((r) => ({
      id: r.id,
      name: r.name,
      rank: r.rank,
      memberCount: r.memberCount ?? 0,
      isBase: !!r.isBase,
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
      roles: roleList,
      baseRoleMembers: baseMembers,
      randomMembers: randomPicks.map((m) => ({
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        roleName: m.roleName,
      })),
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
