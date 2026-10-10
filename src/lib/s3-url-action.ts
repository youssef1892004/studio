// Client/shared safe utility - Server Action directive removed
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || 'studo-public';
const AWS_REGION = process.env.AWS_REGION || 'eu-south-1';
const WASABI_ENDPOINT = "https://s3.eu-south-1.wasabisys.com";

export async function getS3BaseUrl() {
    // Return the base URL pattern: https://s3.region.wasabisys.com
    // Or if using specific bucket subdomain: https://bucket.s3.region...
    // For Wasabi, it's often https://s3.eu-south-1.wasabisys.com
    return WASABI_ENDPOINT;
}
