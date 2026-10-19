const anonKey = '<redacted-jwt>';
const url = 'https://gntpxffonjvnvadjclpl.supabase.co/rest/v1/DriverProfile?select=id,userId,vehicleType,vehiclePlate,vehicleModel,vehicleColor,licenseNumber,licensePhotoUrl,idPhotoUrl,vehiclePhotoUrl,insurancePhotoUrl,status,rejectionReason,createdAt,isOnline,currentLat,currentLng,lastLocationAt,rating,totalDeliveries,completionRate,totalEarnings&userId=eq.00000000-0000-0000-0000-000000000000';

const fakeJwt = '<redacted-jwt>'; // invalid signature, but postgrest on railway might check signature? 

// Actually, PostgREST verifies the JWT signature using the JWT secret.
// I can't generate a valid JWT without the secret.
