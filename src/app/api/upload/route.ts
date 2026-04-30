import { NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';

export async function GET(request: Request) {
  try {
    const region = process.env.AWS_REGION;
    const bucketName = process.env.AWS_S3_BUCKET_NAME;

    if (!region || !bucketName) {
      console.error('Missing AWS_REGION or AWS_S3_BUCKET_NAME environment variables.');
      return NextResponse.json(
        { error: 'Server configuration error.' },
        { status: 500 }
      );
    }

    const s3Client = new S3Client({ region });
    
    // Generate a unique file key
    const fileKey = crypto.randomUUID();

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: fileKey,
    });

    // Generate the presigned URL, valid for 1 hour (3600 seconds)
    const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });

    return NextResponse.json({
      presignedUrl,
      fileKey,
    });
  } catch (error) {
    console.error('Error generating presigned URL:', error);
    return NextResponse.json(
      { error: 'Failed to generate presigned URL.' },
      { status: 500 }
    );
  }
}
