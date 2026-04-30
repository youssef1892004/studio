import { NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';

export async function GET(request: Request) {
  try {
    const region = process.env.AWS_REGION;
    const bucketName = process.env.AWS_S3_BUCKET_NAME;

    if (!region || !bucketName) {
      return NextResponse.json(
        { error: 'AWS region or bucket name is not configured.' },
        { status: 500 }
      );
    }

    const s3Client = new S3Client({ region });
    const fileKey = uuidv4();

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: fileKey,
    });

    // URL expires in 1 hour (3600 seconds)
    const preSignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });

    return NextResponse.json({
      url: preSignedUrl,
      key: fileKey,
    });
  } catch (error) {
    console.error('Error generating pre-signed URL:', error);
    return NextResponse.json(
      { error: 'Failed to generate pre-signed URL.' },
      { status: 500 }
    );
  }
}
