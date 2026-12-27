/** Minimal ambient shims so server/fileStorage typechecks without a full node_modules tree. */
declare const process: { env: Record<string, string | undefined> };
declare const console: { log: (...a: unknown[]) => void; warn: (...a: unknown[]) => void; error: (...a: unknown[]) => void };
declare function setTimeout(handler: (...args: unknown[]) => void, timeout?: number): unknown;
declare const Buffer: {
  from(data: ArrayBuffer | Uint8Array | string): Uint8Array & { length: number };
  concat(chunks: Uint8Array[]): Uint8Array & { length: number };
};
declare module "path" {
  export function basename(p: string): string;
}
declare module "express" {
  export interface Request { userId?: string; headers: Record<string, unknown>; }
  export interface Response {
    status(code: number): Response;
    json(body: unknown): void;
    redirect(code: number, url: string): void;
    setHeader(k: string, v: string): void;
    send(body: unknown): void;
  }
  export type NextFunction = (err?: unknown) => void;
}
declare module "@aws-sdk/client-s3" {
  export class S3Client {
    constructor(config: unknown);
    send(command: unknown): Promise<any>;
  }
  export class PutObjectCommand { constructor(input: unknown); input?: any; }
  export class GetObjectCommand { constructor(input: unknown); input?: any; }
  export class DeleteObjectCommand { constructor(input: unknown); input?: any; }
  export class HeadObjectCommand { constructor(input: unknown); input?: any; }
}
declare module "@aws-sdk/s3-request-presigner" {
  export function getSignedUrl(client: unknown, command: unknown, opts?: { expiresIn?: number }): Promise<string>;
}
declare module "../../db" {
  export const supabaseDb: any;
}
