import { env } from '$env/dynamic/public';

// Match the importer's explicit opt-in. Compose maps OVIS_DNPM_ENABLED here.
export const dnpmEnabled = env.PUBLIC_DNPM_ENABLED?.trim().toLowerCase() === 'true';
