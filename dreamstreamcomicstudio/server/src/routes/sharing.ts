import { Router, Request, Response, NextFunction } from 'express';
import { getSupabaseAdmin } from '../services/supabase.js';
import { projectHasComicDoc } from '../comic/store.js';

/** Comic Studio (v4) comics are shared and published only from the studio Share sheet. */
export const USE_STUDIO_SHARE = 'USE_STUDIO_SHARE';

/** The project is force-private (moderation); it can't be shared or served via a share. */
export const FORCED_PRIVATE = 'FORCED_PRIVATE';

/** The database lets no link open while the account is set to be deleted (account_deletion_guard). */
export const ACCOUNT_CHANGING = 'ACCOUNT_CHANGING';
const REFUSED_BY_DATABASE = '42501';

/** Moderation bookkeeping never reaches a share viewer. */
const publicShareProject = (project: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(project)) {
        if (key === 'is_forced_private' || key.startsWith('forced_private_') || key.startsWith('republish_')) continue;
        out[key] = value;
    }
    return out;
};

/** The one answer for a link that does not resolve: unknown, revoked, or no longer its owner's comic. */
const SHARE_NOT_FOUND = { error: { message: 'Share not found or revoked' } } as const;

type ShareRow = Record<string, any>;
type ProjectRow = Record<string, any>;

/** An id no row has: the project lookup runs with it when there is no live share to look up. */
const NO_ROW_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Resolve a live share token to its share and project, or null. A share only ever serves a
 * comic that belongs to the person who made the share: when the project's owner is not the
 * share's owner (or the project is gone), the token resolves exactly like an unknown one, so
 * every such case leaves through the same `null` and the same 404 before any other check runs.
 * Every token takes the same two lookups: with no live share, the project lookup still runs (on
 * an id no row has), so an unknown token and a mismatched one take the same path.
 */
export const resolveShareToken = async (
    admin: ReturnType<typeof getSupabaseAdmin>,
    token: string
): Promise<{ share: ShareRow; project: ProjectRow } | null> => {
    const { data: found, error } = await admin
        .from('comic_shares')
        .select('*')
        .eq('share_token', token)
        .is('revoked_at', null)
        .maybeSingle();
    if (error) throw error;
    const usable = (row: ShareRow | null): row is ShareRow =>
        !!row && typeof row.owner_id === 'string' && !!row.owner_id && typeof row.project_id === 'string' && !!row.project_id;
    const share: ShareRow | null = usable(found) ? found : null;

    const { data: project, error: projErr } = await admin
        .from('projects')
        .select('*')
        .eq('id', share ? share.project_id : NO_ROW_ID)
        .eq('user_id', share ? share.owner_id : NO_ROW_ID)
        .maybeSingle();
    if (projErr) throw projErr;
    if (!share || !project || project.user_id !== share.owner_id) return null;
    return { share, project };
};

const sharingRouter = Router();

// ---------- CREATE SHARE ----------
sharingRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: { message: 'Authentication required' } });

        const { projectId, shareType, allowedEmails, allowedUsernames, expiresInHours, allowDownload, allowReshare } = req.body;
        if (!projectId || !shareType || !['public', 'private'].includes(shareType)) {
            return res.status(400).json({ error: { message: 'projectId and shareType (public|private) required' } });
        }

        const admin = getSupabaseAdmin();

        // Verify ownership
        const { data: project, error: projErr } = await admin
            .from('projects')
            .select('*')
            .eq('id', projectId)
            .maybeSingle();
        if (projErr) throw projErr;
        if (!project || project.user_id !== userId) {
            return res.status(403).json({ error: { message: 'You can only share your own projects' } });
        }
        // A comic made private by moderation can't be shared until a republish is approved
        // (a share link would otherwise keep serving it).
        if (project.is_forced_private === true) {
            return res.status(409).json({
                error: {
                    code: FORCED_PRIVATE,
                    message: 'This comic was made private by moderation. Request a review before sharing it.',
                    details: { code: FORCED_PRIVATE }
                }
            });
        }

        // Comic Studio (v4) comics publish through the studio, never through a classic share:
        // a classic "public" share would flip is_public on the live draft (and the database
        // guard refuses client is_public changes on v4 rows anyway).
        if (await projectHasComicDoc(admin, projectId)) {
            return res.status(409).json({
                error: {
                    code: USE_STUDIO_SHARE,
                    message: 'Share Comic Studio comics from the studio Share sheet.',
                    details: { code: USE_STUDIO_SHARE }
                }
            });
        }

        // A share never publishes the comic. A public share is a link that needs sign-in and is read through
        // the service role (GET /token/:token), so it needs no is_public; setting it made a classic comic,
        // which has no publish check or rating, readable by anyone by id. The database refuses that too
        // (server/sql/classic_publish_gate_2026_11.sql).

        const expiresAt = expiresInHours
            ? new Date(Date.now() + Number(expiresInHours) * 3600000).toISOString()
            : null;

        const { data: share, error: insertErr } = await admin
            .from('comic_shares')
            .insert({
                project_id: projectId,
                owner_id: userId,
                share_type: shareType,
                allowed_emails: allowedEmails || [],
                allowed_usernames: allowedUsernames || [],
                expires_at: expiresAt,
                allow_download: allowDownload ?? false,
                allow_reshare: allowReshare ?? false,
            })
            .select()
            .single();

        if (insertErr?.code === REFUSED_BY_DATABASE && /^This account is /.test(insertErr.message || '')) {
            return res.status(409).json({
                error: {
                    code: ACCOUNT_CHANGING,
                    message: /set to be deleted/.test(insertErr.message)
                        ? 'Your account is set to be deleted, so new links are off. Keep your account to share again.'
                        : 'Your account is being changed right now. Try again in a moment.',
                    details: { code: ACCOUNT_CHANGING }
                }
            });
        }
        if (insertErr) throw insertErr;

        res.status(201).json({ share });
    } catch (err) {
        next(err);
    }
});

// ---------- VALIDATE SHARE TOKEN ----------
// This route works with optionalAuth — it checks if the user is allowed
sharingRouter.get('/token/:token', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const token = req.params.token;
        if (!token) return res.status(400).json({ error: { message: 'Token required' } });

        const admin = getSupabaseAdmin();
        // The share and its project resolve together, and only when the project is still the
        // share owner's: anything else answers like an unknown token, before expiry or access.
        const resolved = await resolveShareToken(admin, token);
        if (!resolved) return res.status(404).json(SHARE_NOT_FOUND);
        const { share, project } = resolved;

        // Check expiry
        if (share.expires_at && new Date(share.expires_at) < new Date()) {
            return res.status(410).json({ error: { message: 'Share link has expired' } });
        }

        // Check access for private shares
        if (share.share_type === 'private') {
            const userId = req.user?.id;
            if (!userId) {
                return res.status(401).json({ error: { message: 'Login required to view this comic' }, loginRequired: true });
            }

            // Get user email + username
            const { data: profile } = await admin
                .from('profiles')
                .select('email, username')
                .eq('id', userId)
                .maybeSingle();

            const userEmail = profile?.email?.toLowerCase() || '';
            const userName = profile?.username?.toLowerCase() || '';
            const allowedEmails = (share.allowed_emails || []).map((e: string) => e.toLowerCase());
            const allowedUsernames = (share.allowed_usernames || []).map((u: string) => u.toLowerCase());

            const isOwner = share.owner_id === userId;
            const emailAllowed = allowedEmails.includes(userEmail);
            const usernameAllowed = allowedUsernames.includes(userName);

            if (!isOwner && !emailAllowed && !usernameAllowed) {
                return res.status(403).json({ error: { message: 'You do not have access to this comic' } });
            }
        } else {
            // Public share — still require login
            if (!req.user?.id) {
                return res.status(401).json({ error: { message: 'Login required to view shared comics' }, loginRequired: true });
            }
        }

        const viewerId = req.user?.id;
        // The share owner and the project owner are the same person here (resolveShareToken).
        const viewerIsOwner = !!viewerId && viewerId === project.user_id;
        // Moderation: a force-private comic is never served through a share link (same 404 as
        // a revoked link, so the link reveals nothing about why).
        if (project.is_forced_private === true && !viewerIsOwner) {
            return res.status(404).json(SHARE_NOT_FOUND);
        }
        // Comic Studio (v4) comics are read through the studio's sanitized public reader. The
        // listing row's mirrored state carries the live draft cover path and the private style
        // spec, so a (pre-existing) classic share never serves it.
        if (await projectHasComicDoc(admin, String(project.id))) {
            return res.status(409).json({
                error: {
                    code: USE_STUDIO_SHARE,
                    message: 'This comic is shared from Comic Studio. Ask the creator for its studio link.',
                    details: { code: USE_STUDIO_SHARE }
                }
            });
        }

        res.json({
            project: publicShareProject(project as Record<string, unknown>),
            share: {
                id: share.id,
                shareType: share.share_type,
                allowDownload: share.allow_download,
                allowReshare: share.allow_reshare,
                expiresAt: share.expires_at,
            }
        });
    } catch (err) {
        next(err);
    }
});

// ---------- LIST SHARES FOR A PROJECT ----------
sharingRouter.get('/project/:projectId', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: { message: 'Authentication required' } });

        const admin = getSupabaseAdmin();
        const { data: shares, error } = await admin
            .from('comic_shares')
            .select('*')
            .eq('project_id', req.params.projectId)
            .eq('owner_id', userId)
            .order('created_at', { ascending: false });

        if (error) throw error;
        res.json({ shares: shares || [] });
    } catch (err) {
        next(err);
    }
});

// ---------- REVOKE SHARE (POST — this is what the client calls) ----------
sharingRouter.post('/:shareId/revoke', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: { message: 'Authentication required' } });

        const admin = getSupabaseAdmin();
        const { error } = await admin
            .from('comic_shares')
            .update({ revoked_at: new Date().toISOString() })
            .eq('id', req.params.shareId)
            .eq('owner_id', userId);

        if (error) throw error;
        res.json({ success: true });
    } catch (err) {
        next(err);
    }
});

// ---------- REVOKE SHARE (DELETE — kept for backward compatibility) ----------
sharingRouter.delete('/:shareId', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: { message: 'Authentication required' } });

        const admin = getSupabaseAdmin();
        const { error } = await admin
            .from('comic_shares')
            .update({ revoked_at: new Date().toISOString() })
            .eq('id', req.params.shareId)
            .eq('owner_id', userId);

        if (error) throw error;
        res.json({ success: true });
    } catch (err) {
        next(err);
    }
});

export { sharingRouter };
