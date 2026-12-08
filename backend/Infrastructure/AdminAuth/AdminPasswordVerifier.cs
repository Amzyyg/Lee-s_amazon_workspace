using System.Security.Cryptography;
using System.Text;

namespace Yfn.Workbench.Api.Infrastructure;

// Salted PBKDF2-HMAC-SHA256 with the framework's built-in derivation, never a hand-written KDF and never a provider call.
// The iteration count is the one the local setup script writes; a stored file with a different accepted count is honoured
// as stored, so raising the constant later does not lock the existing administrator out.
public static class AdminPasswordVerifier
{
    public const int Iterations = 600_000;
    public const int SaltBytes = 16;
    public const int HashBytes = 32;

    // Both operands are always evaluated (bitwise AND, no short circuit) so a wrong username costs the same derivation as
    // a wrong password and neither can be told apart by timing or by the answer.
    public static bool Verify(AdminCredential credential, string username, string password)
    {
        var usernameMatches = FixedEquals(Encoding.UTF8.GetBytes(credential.Username), Encoding.UTF8.GetBytes(username ?? ""));
        var passwordMatches = VerifyPassword(credential.Iterations, credential.Salt, credential.Hash, password ?? "");
        return usernameMatches & passwordMatches;
    }

    public static bool VerifyPassword(int iterations, byte[] salt, byte[] expected, string password)
    {
        var derived = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password ?? ""), salt, iterations,
            HashAlgorithmName.SHA256, expected.Length);
        try { return CryptographicOperations.FixedTimeEquals(derived, expected); }
        finally { CryptographicOperations.ZeroMemory(derived); }
    }

    private static bool FixedEquals(byte[] left, byte[] right) =>
        left.Length == right.Length && CryptographicOperations.FixedTimeEquals(left, right);
}
