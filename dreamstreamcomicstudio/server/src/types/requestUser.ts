// The signed-in person on an Express request (middleware/auth.ts fills it in). It stands alone, so a file that only reads
// `req.user` knows its type without the sign-in code beside it.

declare module 'express-serve-static-core' {
    interface Request {
        user?: {
            id: string;
            email?: string;
        };
    }
}

export {};
