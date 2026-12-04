/*
[configuration]

[OptionRangeFloat]
GUIName = HDR Power
OptionName = HDR_POWER
MinValue = 0.0
MaxValue = 8.0
StepAmount = 0.01
DefaultValue = 1.30

[OptionRangeFloat]
GUIName = Radius 1
OptionName = RADIUS1
MinValue = 0.0
MaxValue = 8.0
StepAmount = 0.01
DefaultValue = 0.793

[OptionRangeFloat]
GUIName = Radius 2
OptionName = RADIUS2
MinValue = 0.0
MaxValue = 8.0
StepAmount = 0.01
DefaultValue = 0.87

[/configuration]
*/

float3 FakeHDRTap(float2 uv, float2 offset_pixels, float radius, float2 inv_res)
{
  return SampleLocation(uv + offset_pixels * radius * inv_res).rgb;
}

void main()
{
  float2 uv = GetCoordinates();
  float2 inv_res = GetInvResolution();

  float hdr_power = abs(GetOption(HDR_POWER));
  float radius1 = GetOption(RADIUS1);
  float radius2 = GetOption(RADIUS2);

  float3 color = Sample().rgb;

  float3 bloom_sum1 = float3(0.0, 0.0, 0.0);
  bloom_sum1 += FakeHDRTap(uv, float2( 1.5, -1.5), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2(-1.5, -1.5), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2( 1.5,  1.5), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2(-1.5,  1.5), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2( 0.0, -2.5), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2( 0.0,  2.5), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2(-2.5,  0.0), radius1, inv_res);
  bloom_sum1 += FakeHDRTap(uv, float2( 2.5,  0.0), radius1, inv_res);
  bloom_sum1 *= 0.005;

  float3 bloom_sum2 = float3(0.0, 0.0, 0.0);
  bloom_sum2 += FakeHDRTap(uv, float2( 1.5, -1.5), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2(-1.5, -1.5), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2( 1.5,  1.5), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2(-1.5,  1.5), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2( 0.0, -2.5), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2( 0.0,  2.5), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2(-2.5,  0.0), radius2, inv_res);
  bloom_sum2 += FakeHDRTap(uv, float2( 2.5,  0.0), radius2, inv_res);
  bloom_sum2 *= 0.010;

  float dist = radius2 - radius1;
  float3 hdr = (color + (bloom_sum2 - bloom_sum1)) * dist;
  float3 blend = hdr + color;

  float3 result = pow(abs(blend), float3(hdr_power, hdr_power, hdr_power)) + hdr;
  result = clamp(result, float3(0.0, 0.0, 0.0), float3(1.0, 1.0, 1.0));

  SetOutput(float4(result, 1.0));
}