// src/app/api/register/route.ts
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';

function jsonResponse(data: any, status: number) {
  return new NextResponse(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST(request: NextRequest) {
  if (!process.env.HASURA_GRAPHQL_URL || !process.env.HASURA_ADMIN_SECRET) {
    console.error("Server configuration error: Hasura environment variables are missing.");
    return jsonResponse({ message: 'خطأ في إعدادات الخادم.' }, 500);
  }

  try {
    const body = await request.json();
    const { displayName, email, password, phoneNumber } = body;

    if (!displayName || !email || !password || !phoneNumber) {
      return jsonResponse({ message: 'الرجاء ملء جميع الحقول.' }, 400);
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[a-zA-Z\d\w\W]{8,}$/;
    if (!passwordRegex.test(password)) {
      return jsonResponse({ message: 'يجب أن تحتوي كلمة المرور على 8 أحرف على الأقل، وحرف كبير وصغير ورقم.' }, 400);
    }

    const password_hash = await bcrypt.hash(password, 10);

    const INSERT_USER_MUTATION = `
      mutation insertUser($object: auth_users_insert_input!) {
        insert_auth_users_one(object: $object) {
          id
          email
          display_name
        }
      }
    `;

    const variables = {
      object: {
        display_name: displayName,
        email: email,
        phone_number: phoneNumber,
        password_hash: password_hash,
        locale: "ar",
        default_role: "user",
        user_roles: {
          data: [{ role: "user" }]
        }
      }
    };

    const hasuraResponse = await fetch(process.env.HASURA_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET,
      },
      body: JSON.stringify({ query: INSERT_USER_MUTATION, variables: variables })
    });

    const hasuraData = await hasuraResponse.json();

    if (hasuraData.errors) {
      if (hasuraData.errors[0]?.extensions?.code === 'constraint-violation') {
        throw new Error('هذا البريد الإلكتروني مسجل بالفعل.');
      }
      console.error("Hasura Error:", hasuraData.errors);
      throw new Error(hasuraData.errors[0].message);
    }

    if (!hasuraData.data || !hasuraData.data.insert_auth_users_one) {
      console.error("Unexpected Hasura response:", hasuraData);
      throw new Error("Failed to create user in the database.");
    }

    const createdUser = hasuraData.data.insert_auth_users_one;
    return jsonResponse({
      id: createdUser.id,
      email: createdUser.email,
      displayName: createdUser.display_name,
    }, 201);

  } catch (error: any) {
    console.error("Registration Error:", error.message);
    return jsonResponse({ message: error.message || 'An unexpected error occurred' }, 500);
  }
}