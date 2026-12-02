using Microsoft.EntityFrameworkCore;

namespace BowlingApi.Data;

public class BowlingDbContext : DbContext
{
    public BowlingDbContext(DbContextOptions<BowlingDbContext> options) : base(options) { }

    public DbSet<GameSession> GameSessions => Set<GameSession>();
    public DbSet<Player> Players => Set<Player>();
    public DbSet<Turn> Turns => Set<Turn>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<GameSession>(entity =>
        {
            entity.HasKey(e => e.GameSessionId);
            entity.Property(e => e.Status).IsRequired().HasMaxLength(32);
            entity.HasMany(e => e.Players)
                .WithOne(p => p.GameSession)
                .HasForeignKey(p => p.GameSessionId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasMany(e => e.Turns)
                .WithOne()
                .HasForeignKey(t => t.GameSessionId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Player>(entity =>
        {
            entity.HasKey(e => e.PlayerId);
            entity.Property(e => e.Name).IsRequired().HasMaxLength(100);
            entity.Property(e => e.TurnOrder).IsRequired();
            entity.HasMany(e => e.Turns)
                .WithOne(t => t.Player)
                .HasForeignKey(t => t.PlayerId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Turn>(entity =>
        {
            entity.HasKey(t => new { t.GameSessionId, t.PlayerId, t.TurnId });
            entity.Property(t => t.TurnId).IsRequired().HasMaxLength(4);
            entity.Property(t => t.TurnNumber).IsRequired();
            entity.Property(t => t.ScoreText).IsRequired().HasMaxLength(16);

            entity.HasIndex(t => new { t.GameSessionId, t.PlayerId, t.TurnId }).IsUnique();
            entity.HasIndex(t => new { t.GameSessionId, t.PlayerId, t.TurnNumber }).IsUnique();

            entity.ToTable(t =>
            {
                t.HasCheckConstraint("CK_Turn_TurnNumber", "TurnNumber >= 1 AND TurnNumber <= 10");
                t.HasCheckConstraint("CK_Turn_TurnId", "TurnId IN ('F1','F2','F3','F4','F5','F6','F7','F8','F9','F10')");
            });
        });
    }
}
